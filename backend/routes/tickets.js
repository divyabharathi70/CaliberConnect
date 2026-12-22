import {serialized,manual,route,activeDepartment} from '../services/routing.js'
import {setTargets,warningMs} from '../services/sla.js'
import {job} from '../models/notification.js'
import conversation from './conversation.js'
import collaboration from './collaboration.js'
import {upload,withFiles,publicFiles} from '../middleware/files.js'
import {Router} from 'express'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {Ticket} from '../models/ticket.js'
import {Project,Department} from '../models/directory.js'
import {User} from '../models/accounts.js'
import {authenticate,authorize,check} from '../middleware/auth.js'
import {id} from '../validators/directory.js'
import {commands,create,query,categories,priorities,statuses} from '../validators/ticket.js'
import {scope,apply,record} from '../services/tickets.js'
import {normalizeStatus} from '../validators/project.js'
import {customerProjectScope} from '../services/projects.js'
import {canAccessCollaboration,findTicketAccess,logCollaboration} from '../services/collaboration.js'

const router=Router()
router.use(authenticate,(req,res,next)=>{
  if(req.method!=='GET'||(req.path!=='/' && !/^\/[a-f0-9]{24}\/comments$/i.test(req.path)&&
    !/^\/[a-f0-9]{24}\/collaboration\/(agents|messages)$/i.test(req.path))) z.strictObject({}).parse(req.query)
  next()
})
router.get('/options',async(req,res)=>{
  const departments=await Department.find(activeDepartment).select('name categories issueTypes')
  const mappings=departments.flatMap(d=>d.categories.map(category=>({category,types:d.issueTypes})))
  res.json({categories:[...new Set([...mappings.map(m=>m.category),...categories])],priorities,statuses,mappings,
    departments:req.user.role==='ADMIN'?await Department.find().select('name'):undefined})
})

function present(ticket,user){
  const item=ticket.toObject()
  delete item.pending
  if(user.role==='CUSTOMER'){
    delete item.assignments
    if(item.resolutionDetails) item.resolutionDetails={summary:item.resolutionDetails.summary,resolvedAt:item.resolutionDetails.resolvedAt}
    for(const event of item.history??[]){
      if(event.action!=='Status'||event.newValue!=='REOPENED') delete event.reason
    }
  }
  if(!canAccessCollaboration(ticket,user)){
    delete item.collaborators
    delete item.collaborationActivity
  }
  return item
}
const populate=(user,compact=false)=>[publicFiles,
  {path:'assignedAgentId',select:'name'},{path:'projectId',select:'projectName components.name',
    ...(compact?{select:'projectName'}:{}),
    ...(user.role==='CUSTOMER'?{match:customerProjectScope(user)}:{})},
  {path:'companyId',select:'companyName'},{path:'customerId',select:'name'},
  {path:'departmentId',select:'name'}
]
const listPopulate=user=>user.role==='CUSTOMER'?[{path:'assignedAgentId',select:'name'},
  {path:'projectId',select:'projectName components.name',match:customerProjectScope(user)}]:populate(user)
router.post('/',authorize('CUSTOMER'),upload,serialized(async(req,res)=>{
  const data=create.parse(req.body)
  const {companyId,_id:customerId}=req.user
  const notAssigned='You are not authorized to raise a ticket for this project because it is not assigned to your account.'
  check(data.projectId&&!data.projectName,403,notAssigned)
  check(req.user.selectedProjectIds?.some(projectId=>projectId.equals(data.projectId)),403,notAssigned)
  const project=await Project.findOne({_id:data.projectId,deletedAt:null,companyId})
    .select('projectName status components versions')
  check(project,404,'Project not found')
  check(normalizeStatus(project.status)==='ACTIVE',422,'Only active projects accept new tickets')
  const component=data.projectComponentId?project.components.id(data.projectComponentId):null
  check(!data.projectComponentId||component?.status==='ACTIVE',422,'Select an active component from this project')
  check(!project.components.length||component,422,'Select a project component')
  const release=data.projectVersionId?project.versions.id(data.projectVersionId):null
  check(!data.projectVersionId||release?.status==='RELEASED',422,'Select a released project version')
  if(component){
    check(await Department.exists({categories:data.category,issueTypes:data.issueType}),
      422,'Select a configured issue type for this category')
  }
  const ticket=new Ticket({...data,companyId,customerId,projectId:project?._id,projectName:project?.projectName??data.projectName,
    ticketNumber:'CC-'+randomUUID().slice(0,13).replace('-','').toUpperCase()})
  await setTargets(ticket)
  record(ticket,req.user,'Status',null,'OPEN')
  const outcome=await route(ticket)
  ticket.pending=[job(ticket,req.user,outcome)]
  await withFiles(req,ticket.id,'PUBLIC',ids=>{ticket.attachments=ids;return ticket.save()})
  req.app.locals.store?.invalidate('dashboard')
  req.app.locals.live?.publish(ticket,ticket.assignedAgentId?['ticket:created','ticket:assigned','ticket:updated']:['ticket:created'],req.user.id)
  res.status(201).json(present(ticket,req.user))
}))

router.get('/',async(req,res)=>{
  const {page,limit,search,sort,from,to,mine,unassigned,kind,sla,agentId,deleted,...fields}=query.parse(req.query)
  check(!deleted||req.user.role==='ADMIN',403,'Deleted tickets are admin only')
  check(!fields.companyId||req.user.role==='ADMIN',403,'Restricted filter')
  const where={...fields,...scope(req.user)}
  if(deleted)where.deletedAt={$ne:null}
  check(!(unassigned||fields.departmentId||agentId)||req.user.role==='ADMIN',403,'Restricted filter')
  if(agentId)where.assignedAgentId=agentId
  if(unassigned)where.assignedAgentId=null
  if(kind&&!fields.projectId)where.projectId=kind==='project'?{$ne:null}:null
  if(sla){
    const now=new Date()
    const due=sla==='late'?{$lte:now}:{$gt:now,$lte:new Date(+now+warningMs)}
    where.$and=[{status:{$nin:['RESOLVED','CLOSED','CANCELLED']}},
      {$or:[{firstResponseAt:null,responseDeadline:due},{resolutionDeadline:due}]}]
  }
  if(mine){
    check(req.user.role==='SUPPORT_AGENT',403,'Restricted filter')
    where.assignedAgentId=req.user._id
  }
  if(from||to){
    check(!from||!to||from<=to,400,'Invalid date range')
    where.createdAt={}
    if(from) where.createdAt.$gte=new Date(from)
    if(to) where.createdAt.$lt=new Date(Date.parse(to)+86400000)
  }
  if(search){
    const literal=new RegExp(search.replace(/[^a-zA-Z0-9 ]/g,c=>'\\'+c),'i')
    ;(where.$and??=[]).push({$or:[{ticketNumber:literal},{subject:literal}]})
  }
  const [items,total]=await Promise.all([
    Ticket.find(where).select('-pending -history -assignments -resolutionDetails -description')
      .select(req.user.role==='CUSTOMER'||req.user.role==='SUPPORT_AGENT'?'-collaborators -collaborationActivity':'')
      .sort({[sort]:sort==='responseDeadline'?1:-1,_id:1}).skip((page-1)*limit).limit(limit).populate(listPopulate(req.user)),
    Ticket.countDocuments(where)
  ])
  res.json({items,total,page,limit})
})

async function load(req,includeDeleted=false,allowCollaborator=false){
  if(allowCollaborator&&req.user.role==='SUPPORT_AGENT'){
    const ticket=await findTicketAccess(req.user,id.parse(req.params.id),{includeDeleted})
    check(ticket,404,'Ticket not found')
    return ticket
  }
  const filter={...scope(req.user),_id:id.parse(req.params.id)}
  if(includeDeleted&&req.user.role==='ADMIN')delete filter.deletedAt
  const ticket=await Ticket.findOne(filter)
  check(ticket,404,'Ticket not found')
  return ticket
}
router.get('/:id',async(req,res)=>{
  const ticket=await load(req,true,true)
  const collaborators=canAccessCollaboration(ticket,req.user)
    ?[{path:'collaborators.agentId',select:'name email departmentId',populate:{path:'departmentId',select:'name'}}]
    :[]
  await ticket.populate([...populate(req.user,true),...collaborators])
  res.json(present(ticket,req.user))
})
router.get('/:id/history',async(req,res)=>res.json(present(await load(req,true),req.user).history))
for(const restoring of [false,true]){
  router[restoring?'patch':'delete'](restoring?'/:id/restore':'/:id',authorize('ADMIN'),serialized(async(req,res)=>{
    const {version}=z.strictObject({version:z.number().int().nonnegative()}).parse(req.body)
    const ticket=await load(req,true)
    check(Boolean(ticket.deletedAt)===restoring,409,restoring?'Ticket is already active':'Ticket is already deleted')
    check(ticket.version===version,409,'This ticket changed. Refresh before trying again.')
    ticket.deletedAt=restoring?undefined:new Date()
    ticket.deletedBy=restoring?undefined:req.user._id
    record(ticket,req.user,restoring?'Restored':'Deleted',null,restoring?'Restored':'Moved to deleted tickets')
    try{await ticket.save()}catch(error){check(error.name!=='VersionError',409,'This ticket changed. Refresh before trying again.');throw error}
    req.app.locals.store?.invalidate('dashboard')
    req.app.locals.live?.publish(ticket,['ticket:updated'],req.user.id,false,
      {agent:ticket.assignedAgentId,department:ticket.departmentId,customer:ticket.customerId,deleted:!restoring})
    res.status(204).end()
  }))
}
router.use('/:id',conversation)
router.use('/:id/collaboration',collaboration)
for(const [name,schema] of Object.entries(commands)){
  const edit=name==='edit'
  router[edit?'put':'patch'](edit?'/:id':'/:id/'+name,...(name==='resolve'?[upload]:[]),serialized(async(req,res)=>{
    if(req.is('multipart/form-data') && typeof req.body.version==='string' && /^\d+$/.test(req.body.version)) req.body.version=Number(req.body.version)
    const data=schema.parse(req.body)
    const ticket=await load(req)
    const conflict='This ticket changed. Refresh before trying again.'
    check(data.version===ticket.version,409,conflict)
    const previous={agent:ticket.assignedAgentId,department:ticket.departmentId,status:ticket.status}
    let outcome=name
    const changed=name==='edit'&&ticket.issueType!==data.issueType
    if(['assign','reassign'].includes(name))await manual(ticket,req.user,name,data)
    else await apply(ticket,req.user,name,data)
    const primaryChanged=String(previous.agent??'')!==String(ticket.assignedAgentId??'')
    if(primaryChanged){
      const ids=[previous.agent,ticket.assignedAgentId].filter(Boolean)
      const users=await User.find({_id:{$in:ids}}).select('name')
      const names=new Map(users.map(agent=>[String(agent._id),agent.name]))
      logCollaboration(ticket,req.user,'Primary assignee changed',
        `${names.get(String(previous.agent))??'Unassigned'} → ${names.get(String(ticket.assignedAgentId))??'Unassigned'}`)
    }
    if(changed)outcome=await route(ticket)
    if(!ticket.pending)ticket.pending=[]
    ticket.pending.push(job(ticket,req.user,outcome))
    try{
      await withFiles(req,ticket.id,'PUBLIC',ids=>{
        if(ids.length)ticket.attachments.push(...ids)
        return ticket.save()
      })
    }catch(error){
      check(error.name!=='VersionError',409,conflict)
      throw error
    }
    req.app.locals.store?.invalidate('dashboard')
    const events=[]
    if(name==='assign'||outcome==='autoAssigned')events.push('ticket:assigned')
    if(name==='reassign')events.push('ticket:reassigned')
    if(name==='escalate')events.push('ticket:escalated')
    if(previous.status!==ticket.status)events.push('ticket:statusChanged')
    events.push('ticket:updated')
    req.app.locals.live?.publish(ticket,events,req.user.id,false,previous)
    if(primaryChanged)void req.app.locals.live?.collaboration(ticket.id,['collaboration:updated'])
    res.json(present(ticket,req.user))
  }))
}
export default router







