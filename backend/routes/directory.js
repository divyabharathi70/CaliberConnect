import {Ticket} from '../models/ticket.js'
import {serialized,activeDepartment,workloads,activeStatus} from '../services/routing.js'
import {Router} from 'express'
import bcrypt from 'bcrypt'
import {Company,User} from '../models/accounts.js'
import {Department,Project} from '../models/directory.js'
import {Attachment,Comment,Feedback} from '../models/conversation.js'
import {Incident,KnowledgeArticle} from '../models/support.js'
import {Notification} from '../models/notification.js'
import {z} from 'zod'
import {authenticate,authorize,check} from '../middleware/auth.js'
import {forms,filters,id} from '../validators/directory.js'
import {login} from '../validators/auth.js'

const router=Router()
const admin=authorize('ADMIN')
router.patch('/customers/:id/approval',authenticate,admin,serialized(async(req,res)=>{
  const input=z.strictObject({action:z.enum(['APPROVE','REJECT','SUSPEND','REACTIVATE']),reason:z.string().trim().max(500).optional()}).parse(req.body)
  const customer=await User.findOne({_id:id.parse(req.params.id),role:'CUSTOMER'})
  check(customer,404,'Customer not found')
  const next={APPROVE:'APPROVED',REJECT:'REJECTED',SUSPEND:'SUSPENDED',REACTIVATE:'APPROVED'}[input.action]
  check(input.action!=='APPROVE'||customer.approvalStatus==='PENDING',409,'Only pending registrations can be approved')
  check(input.action!=='REJECT'||customer.approvalStatus==='PENDING',409,'Only pending registrations can be rejected')
  check(input.action!=='SUSPEND'||customer.approvalStatus==='APPROVED',409,'Only approved customers can be suspended')
  check(input.action!=='REACTIVATE'||customer.approvalStatus==='SUSPENDED',409,'Only suspended customers can be reactivated')
  check(input.action!=='REJECT'||!!input.reason,400,'Enter a rejection reason')
  customer.approvalStatus=next
  customer.isActive=next==='APPROVED'
  if(input.action==='APPROVE'||input.action==='REACTIVATE'){
    customer.approvedBy=req.user._id
    customer.approvedAt=new Date()
  }
  if(input.action==='REJECT'){
    customer.rejectedBy=req.user._id
    customer.rejectedAt=new Date()
    customer.rejectionReason=input.reason
  }
  customer.approvalHistory.push({status:next,adminId:req.user._id,reason:input.reason})
  customer.$inc('sessionVersion',1)
  await customer.save()
  if(next==='APPROVED') await Company.updateOne({_id:customer.companyId},{$set:{isActive:true}})
  req.app.locals.live?.revoke(customer.id)
  req.app.locals.store?.invalidate('directory');req.app.locals.store?.invalidate('dashboard')
  req.app.locals.live?.directoryChanged?.()
  res.json({id:customer.id,approvalStatus:next,isActive:customer.isActive})
}))
const resources={
  companies:[Company,['companyName','contactEmail']],
  customers:[User,['name','email'],'CUSTOMER'],
  agents:[User,['name','email','skills'],'SUPPORT_AGENT'],
  departments:[Department,['name','categories']]
}
function scope(req,key,role){
  check(req.user.role==='ADMIN',403,'Access denied')
  return role?{role}:{}
}

function enrich(query,key){
  if(key==='departments') return query.populate('agents','name departmentId').populate('ticketCount')
  if(key==='agents') return query.populate('departmentId','name')
  if(key==='customers') return query.populate('companyId','companyName isActive')
    .populate('approvalHistory.adminId','name')
  return query
}

async function withCounts(items,key){
  if(key==='departments')return items.map(d=>({...d.toJSON(),agentCount:d.agents.length}))
  if(key==='customers'){
    const ids=[...new Set(items.flatMap(customer=>(customer.selectedProjectIds??[]).map(String)))]
    const projects=ids.length?await Project.find({_id:{$in:ids},deletedAt:null}).select('companyId projectName projectKey').lean():[]
    const byId=new Map(projects.map(project=>[String(project._id),project]))
    return items.map(customer=>{
      const selected=(customer.selectedProjectIds??[]).flatMap(projectId=>{
        const project=byId.get(String(projectId))
        if(!project?.companyId||!customer.companyId||String(project.companyId)!==customer.companyId.id)return []
        const {_id,projectName,projectKey}=project
        return [{_id,projectName,projectKey}]
      })
      const result=customer.toObject()
      delete result.selectedProjectIds
      return {...result,projects:selected}
    })
  }
  if(key!=='agents')return items
  const loads=await workloads(items)
  return items.map(a=>({...a.toObject(),activeTickets:loads.get(a.id)?.count??0,totalTickets:loads.get(a.id)?.total??0}))
}

async function verifyRemoval(key,record){
  const ref=record._id
  if(key==='companies'){
    check(!await User.exists({companyId:ref})&&!await Project.exists({companyId:ref})&&!await Ticket.exists({companyId:ref}),
      409,'Deactivate this company while it has customers, projects, or ticket history')
  }else if(key==='departments'){
    check(!record.categories.length&&!record.issueTypes.length&&!await User.exists({departmentId:ref})&&
      !await Project.exists({$or:[{departmentIds:ref},{'components.departmentId':ref}]})&&
      !await Ticket.exists({$or:[{departmentId:ref},{'assignments.previousDepartmentId':ref},{'assignments.newDepartmentId':ref}]}),
      409,'Remove department mappings and memberships or deactivate it to preserve project and ticket history')
  }else{
    if(key==='agents'){
      check(!await Ticket.exists({assignedAgentId:ref,deletedAt:null,status:activeStatus}),409,'Reassign active tickets before removing this agent')
      check(!record.isActive,409,'Deactivate this account before deleting it')
      return
    }
    check(!record.isActive,409,'Deactivate this account before deleting it')
    const dependencies=await Promise.all([
      Ticket.exists({$or:[{customerId:ref},{assignedAgentId:ref},{'history.performedBy':ref},
        {'assignments.previousAgentId':ref},{'assignments.newAgentId':ref},{'assignments.assignedBy':ref}]}),
      Project.exists({$or:[{createdBy:ref},{'components.leadId':ref},{deletedBy:ref}]}),
      Attachment.exists({$or:[{uploadedBy:ref},{removedBy:ref}]}),Comment.exists({senderId:ref}),Feedback.exists({customerId:ref}),
      Incident.exists({$or:[{createdBy:ref},{deletedBy:ref}]}),KnowledgeArticle.exists({$or:[{createdBy:ref},{deletedBy:ref}]}),
      Notification.exists({userId:ref})
    ])
    check(!dependencies.some(Boolean),409,'Keep this account deactivated to preserve linked records or history')
  }
}

router.get('/customers/requests',authenticate,admin,async(req,res)=>{
  const {page,limit,status,search}=z.strictObject({
    page:z.coerce.number().int().min(1).max(100000).default(1),
    limit:z.coerce.number().int().min(1).max(100).default(10),
    status:z.enum(['ALL','PENDING','APPROVED','REJECTED','SUSPENDED']).default('ALL'),
    search:z.string().trim().max(100).default('')
  }).parse(req.query)
  const conditions=[{role:'CUSTOMER','approvalHistory.0':{$exists:true}}]
  if(status!=='ALL')conditions.push({approvalStatus:status})
  if(search){
    const literal=new RegExp(search.replace(/[^a-zA-Z0-9 ]/g,c=>'\\'+c),'i')
    const companies=await Company.find({companyName:literal}).distinct('_id')
    conditions.push({$or:[{name:literal},{email:literal},{companyId:{$in:companies}}]})
  }
  const where={$and:conditions}
  const [items,total,groups]=await Promise.all([
    User.find(where).select('-password -sessionVersion').sort({createdAt:-1,_id:-1})
      .populate('companyId','companyName contactEmail phone address website industry companySize')
      .populate('approvedBy rejectedBy','name email').populate('approvalHistory.adminId','name')
      .skip((page-1)*limit).limit(limit),
    User.countDocuments(where),
    User.aggregate([{$match:{role:'CUSTOMER','approvalHistory.0':{$exists:true}}},{$group:{_id:'$approvalStatus',count:{$sum:1}}}])
  ])
  const counts=Object.fromEntries(groups.map(row=>[row._id,row.count]))
  res.json({items,total,page,limit,summary:{pending:counts.PENDING??0,approved:counts.APPROVED??0,
    rejected:counts.REJECTED??0,suspended:counts.SUSPENDED??0}})
})

router.get('/customers/requests/:id',authenticate,admin,async(req,res)=>{
  const customer=await User.findOne({_id:id.parse(req.params.id),role:'CUSTOMER','approvalHistory.0':{$exists:true}})
    .select('-password -sessionVersion').populate('companyId','companyName contactEmail phone address website industry companySize')
    .populate('approvedBy rejectedBy','name email').populate('approvalHistory.adminId','name')
  check(customer,404,'Registration request not found')
  res.json(customer)
})

for(const [key,[Model,fields,role]] of Object.entries(resources)){
  const path='/'+key
  const schema=forms[key]
  const customerFields=key==='customers'?schema.extend({projectIds:z.array(id).max(100).optional()}):schema
  const create=role?customerFields.extend({password:login.shape.password}):customerFields
  const customerCreate=key==='customers'?customerFields.extend({password:login.shape.password,isActive:z.boolean().optional()}):create
  const edit=key==='customers'?customerFields.extend({isActive:z.boolean().optional()}).omit({companyId:true}):schema

  router.get(path,authenticate,async(req,res)=>{
    const where=scope(req,key,role)
    if(key==='customers')where.approvalStatus={$in:['APPROVED','SUSPENDED']}
    const {page,limit,search,companyId,departmentId,active}=filters.parse(req.query)
    if(companyId){
      check(req.user.role==='ADMIN' && key==='customers',403,'Company filter unavailable')
      where.companyId=companyId
    }
    if(departmentId){
      check(key==='agents',400,'Invalid department filter')
      where.departmentId=departmentId
    }
    if(active!==undefined){
      check(role || key==='companies'||key==='departments',400,'Invalid activity filter')
      where.isActive=active==='true'?{$ne:false}:false
    }
    if(key==='customers'&&req.query.approvalStatus){
      check(req.user.role==='ADMIN'&&['APPROVED','SUSPENDED'].includes(req.query.approvalStatus),400,'Invalid approval status')
      where.approvalStatus=req.query.approvalStatus
    }
    if(search){
      const literal=new RegExp(search.replace(/[^a-zA-Z0-9 ]/g, c=>'\\'+c),'i')
      where.$or=fields.map(field=>({[field]:literal}))
    }
    const [items,total]=await Promise.all([
      enrich(Model.find(where).select('-sessionVersion -key').sort({createdAt:-1,_id:-1}).skip((page-1)*limit).limit(limit),key),
      Model.countDocuments(where)
    ])
    res.json({items:await withCounts(items,key),total,page,limit})
  })

  router.get(path+'/:id',authenticate,async(req,res)=>{
    const where=scope(req,key,role)
    if(key==='customers')where.approvalStatus={$in:['APPROVED','SUSPENDED']}
    const item=await enrich(Model.findOne({...where,_id:id.parse(req.params.id)}).select('-sessionVersion -key'),key)
    check(item,404,'Record not found')
    res.json((await withCounts([item],key))[0])
  })

  async function save(req,res){
    const updating=req.method==='PUT'
    const data=(updating?edit:key==='customers'?customerCreate:create).parse(req.body)
    const record=updating?await Model.findOne({_id:id.parse(req.params.id),...scope(req,key,role),
      ...(key==='customers'?{approvalStatus:{$in:['APPROVED','SUSPENDED']}}:{})}):new Model()
    check(record,404,'Record not found')
    if(key==='agents'&&updating&&((record.departmentId?.toString()??null)!==data.departmentId||!data.isActive)){
      check(!await Ticket.exists({assignedAgentId:record._id,deletedAt:null,status:activeStatus}),409,
        'Reassign active tickets before transferring, removing or disabling this agent.')
    }
    if(data.companyId) check(await Company.exists({_id:data.companyId}),400,'Unknown company')
    if(data.projectIds!==undefined){
      const companyId=data.companyId??record.companyId
      const ids=[...new Set(data.projectIds)]
      check(!ids.length||(companyId&&await Project.countDocuments({_id:{$in:ids},companyId,deletedAt:null})===ids.length),
        422,'Select projects from the customer company')
      delete data.projectIds
      record.selectedProjectIds=ids
    }
    if(data.departmentId) check(await Department.exists({_id:data.departmentId,...activeDepartment}),400,'Unknown department')
    if(data.companyName) data.key=data.companyName.normalize('NFKC').toLowerCase().replace(/\s+/g,' ')
    const profileChanged=updating&&Boolean(role)&&(key!=='customers'||
      ['name','email','isActive'].some(field=>data[field]!==undefined&&record[field]!==data[field]))
    if(role){
      if(profileChanged) record.$inc('sessionVersion',1)
      if(!updating) data.password=await bcrypt.hash(data.password,12)
      data.role=role
    }
    if(key==='customers'&&!updating&&!data.isActive){
      data.approvalStatus='PENDING'
      data.isActive=false
      data.approvalHistory=[{status:'PENDING',adminId:req.user._id}]
    }
    if(key==='departments'){
      const before=JSON.stringify([record.categories,record.issueTypes])
      record.set(data)
      const changed=before!==JSON.stringify([record.categories,record.issueTypes])
      check(record.isActive||!changed,422,'Activate the department before changing mappings')
      if(record.isActive&&record.issueTypes.length){
        check(record.categories.length,422,'Choose at least one category')
        check(!await Department.exists({...activeDepartment,_id:{$ne:record._id},
          categories:{$in:record.categories},issueTypes:{$in:record.issueTypes}}),409,'An active department already handles this category and issue type')
      }
    }else record.set(data)
    await record.save()
    req.app.locals.store?.invalidate('directory')
    req.app.locals.store?.invalidate('dashboard')
    if(key==='customers')req.app.locals.live?.directoryChanged?.()
    if(profileChanged)req.app.locals.live?.revoke(record.id)
    else if(updating&&key==='customers')req.app.locals.live?.projectAccessChanged?.(record.id)
    if(key==='companies' && !record.isActive)req.app.locals.live?.disableCompany(record.id)
    res.status(updating?200:201).json({id:record.id})
  }
  router.post(path,authenticate,admin,serialized(save))
  router.put(path+'/:id',authenticate,admin,serialized(save))
  router.delete(path+'/:id',authenticate,admin,serialized(async(req,res)=>{
    z.strictObject({}).parse(req.query)
    const record=await Model.findOne({_id:id.parse(req.params.id),...scope(req,key,role),
      ...(key==='customers'?{approvalStatus:{$in:['PENDING','APPROVED','REJECTED','SUSPENDED']}}:{})})
    check(record,404,'Record not found')
    await verifyRemoval(key,record)
    await record.deleteOne()
    req.app.locals.store?.invalidate('directory')
    req.app.locals.store?.invalidate('dashboard')
    req.app.locals.live?.directoryChanged?.()
    if(role)req.app.locals.live?.revoke(record.id)
    res.status(204).end()
  }))
}
export default router




