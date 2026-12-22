import {Router} from 'express'
import {z} from 'zod'
import {Project,Department,legacyProjectStatuses} from '../models/directory.js'
import {Company,User} from '../models/accounts.js'
import {Ticket,visibleTicket} from '../models/ticket.js'
import {Attachment,Comment} from '../models/conversation.js'
import {projectJob} from '../models/notification.js'
import {authenticate,authorize,check} from '../middleware/auth.js'
import {upload,withFiles} from '../middleware/files.js'
import {id} from '../validators/directory.js'
import {project,createProject,component,release,status,projectFilters} from '../validators/project.js'
import {activeDepartment,serialized,activeStatus} from '../services/routing.js'
import {projectScope,projectView,ticketCounts} from '../services/projects.js'
import {scope} from '../services/tickets.js'

const router=Router()
const admin=authorize('ADMIN')
const details=[{path:'companyId',select:'companyName'},{path:'departmentIds',select:'name'},
  {path:'components.departmentId',select:'name'},{path:'components.leadId',select:'name'}]
const empty=z.strictObject({})
router.use(authenticate)

router.get('/',async(req,res)=>{
  const {page,limit,search,companyId,departmentId,status,sort,deleted}=projectFilters.parse(req.query)
  const visible=await projectScope(req.user)
  if(deleted){
    check(req.user.role==='ADMIN',403,'Deleted projects are admin only')
    visible.deletedAt={$ne:null}
  }
  const conditions=[visible]
  if(companyId){
    check(req.user.role==='ADMIN',403,'Company filter unavailable')
    conditions.push({companyId})
  }
  if(departmentId)conditions.push({$or:[{departmentIds:departmentId},{'components.departmentId':departmentId}]})
  if(status)conditions.push({status:{$in:[status,...Object.keys(legacyProjectStatuses).filter(key=>legacyProjectStatuses[key]===status)]}})
  if(search){
    const regex=new RegExp(search.replace(/[^a-z0-9 ]/gi,c=>'\\'+c),'i')
    conditions.push({$or:['projectName','projectKey','description'].map(key=>({[key]:regex}))})
  }
  const where={$and:conditions}
  const projectQuery=Project.find(where)
  if(req.user.role!=='CUSTOMER')projectQuery.populate(details)
  const customerProjectIds=req.user.role==='CUSTOMER'?req.user.selectedProjectIds??[]:null
  const [items,total,earlyCounts]=await Promise.all([
    projectQuery.sort({[sort]:sort==='projectName'?1:-1,_id:1}).skip((page-1)*limit).limit(limit),
    Project.countDocuments(where),
    customerProjectIds?ticketCounts(req.user,customerProjectIds):Promise.resolve(null)
  ])
  const counts=earlyCounts??await ticketCounts(req.user,items.map(item=>item._id))
  res.json({items:items.map(p=>({...projectView(p,req.user),counts:counts.get(p.id)})),total,page,limit})
})

router.get('/summary',admin,async(req,res)=>{
  empty.parse(req.query)
  const [projects,tickets]=await Promise.all([
    Project.aggregate([{$match:{deletedAt:null}},{$group:{_id:'$status',count:{$sum:1}}}]),
    Ticket.aggregate([{$match:{...visibleTicket,projectId:{$ne:null}}},{$group:{_id:'$status',count:{$sum:1}}}])
  ])
  const sum=(rows,keys)=>rows.filter(row=>!keys||keys.includes(row._id)).reduce((n,row)=>n+row.count,0)
  res.json({total:sum(projects),active:sum(projects,['ACTIVE','Active']),completed:sum(projects,['COMPLETED','Completed']),
    onHold:sum(projects,['ON_HOLD','On hold']),tickets:sum(tickets),open:sum(tickets,['OPEN',...activeStatus.$in]),
    resolved:sum(tickets,['RESOLVED','CLOSED'])})
})

async function load(req,deleted=false){
  const projectId=id.parse(req.params.id)
  const visible=await projectScope(req.user)
  if(deleted)visible.deletedAt={$ne:null}
  const item=await Project.findOne({$and:[visible,{_id:projectId}]})
  check(item,404,'Project not found')
  return item
}
async function changed(req,item,action){
  item.activity.push({action,actor:req.user.name})
  await item.save()
  req.app.locals.live?.projectChanged?.(item.id)
}
async function verifyDepartments(ids){
  if(!ids?.length)return
  check(await Department.countDocuments({_id:{$in:ids},...activeDepartment})===new Set(ids).size,422,'Choose active departments')
}
router.post('/',admin,serialized(async(req,res)=>{
  const data=createProject.parse(req.body)
  check(await Company.exists({_id:data.companyId}),400,'Unknown company')
  await verifyDepartments(data.departmentIds)
  const item=new Project({...data,createdBy:req.user.id})
  item.projectKey??='PRJ-'+item.id.slice(-12).toUpperCase()
  item.pending=[projectJob(item,req.user,'projectCreated')]
  await changed(req,item,'Project created')
  res.status(201).json({id:item.id})
}))
router.put('/:id',admin,serialized(async(req,res)=>{
  const item=await load(req)
  const data=project.parse(req.body)
  const companyId=data.companyId??item.companyId
  check(companyId&&await Company.exists({_id:companyId}),400,'Select a valid company for this project')
  const companyChanged=Boolean(data.companyId&&!item.companyId?.equals(data.companyId))
  if(companyChanged){
    check(!await Ticket.exists({projectId:item._id,companyId:{$ne:companyId}}),409,
      'This project has tickets from another company and cannot be moved')
    check(!await Attachment.exists({projectId:item._id,removedAt:null}),409,'Review and remove project documents before changing the company')
  }
  await verifyDepartments(data.departmentIds)
  item.set(data)
  item.projectKey??='PRJ-'+item.id.slice(-12).toUpperCase()
  ;(item.pending??=[]).push(projectJob(item,req.user,'projectUpdated'))
  await changed(req,item,companyChanged?'Project company changed':'Project updated')
  res.json({id:item.id})
}))
router.patch('/:id/status',admin,serialized(async(req,res)=>{
  const item=await load(req)
  item.status=z.strictObject({status}).parse(req.body).status
  ;(item.pending??=[]).push(projectJob(item,req.user,'projectUpdated'))
  await changed(req,item,'Project status changed to '+item.status)
  res.json({id:item.id})
}))
router.delete('/:id',admin,serialized(async(req,res)=>{
  empty.parse(req.query)
  const item=await load(req)
  check(!item.components.length&&!item.versions.length&&
    !await Ticket.exists({projectId:item._id})&&
    !await User.exists({selectedProjectIds:item._id})&&
    !await Attachment.exists({projectId:item._id,removedAt:null}),409,
    'Archive this project to preserve its tickets, customer selections, components, versions, or documents')
  item.deletedAt=new Date()
  item.deletedBy=req.user._id
  await changed(req,item,'Project deleted')
  req.app.locals.live?.directoryChanged?.()
  res.status(204).end()
}))
router.patch('/:id/restore',admin,serialized(async(req,res)=>{
  empty.parse(req.query)
  const item=await load(req,true)
  item.deletedAt=undefined
  item.deletedBy=undefined
  await changed(req,item,'Project restored')
  res.status(204).end()
}))
router.get('/:id',async(req,res)=>{
  empty.parse(req.query)
  const item=await load(req)
  const ticketWhere={...scope(req.user),projectId:item._id}
  const documentWhere={projectId:item._id,_id:{$in:item.attachments},removedAt:null,...(req.user.role==='CUSTOMER'?{visibility:'PUBLIC'}:{})}
  const [counts,tickets,documents,componentIssues]=await Promise.all([
    ticketCounts(req.user,[item._id]),
    Ticket.find(ticketWhere).sort({updatedAt:-1}).limit(30)
      .select('ticketNumber subject category issueType projectComponentId departmentId assignedAgentId priority status createdAt updatedAt')
      .populate('departmentId assignedAgentId','name').lean(),
    Attachment.find(documentWhere).select('originalName size visibility createdAt').lean(),
    Ticket.aggregate([{$match:{...ticketWhere,projectComponentId:{$ne:null}}},
      {$group:{_id:'$projectComponentId',total:{$sum:1},open:{$sum:{$cond:[
        {$in:['$status',['RESOLVED','CLOSED']]},0,1]}}}},{$sort:{total:-1,_id:1}}]),
    req.user.role==='CUSTOMER'?Promise.resolve(item):item.populate(details)
  ])
  res.json({...projectView(item,req.user),counts:counts.get(item.id),tickets,documents,componentIssues})
})
for(const [field,schema,label] of [['components',component,'Component'],['versions',release,'Version']]){
  const save=serialized(async(req,res)=>{
    const item=await load(req)
    const data=schema.parse(req.body)
    const entries=item[field]
    const current=req.params.entryId?entries.id(id.parse(req.params.entryId)):null
    check(!req.params.entryId||current,404,label+' not found')
    check(current||entries.length<100,422,'Project has reached the '+field+' limit')
    const uniqueKey=field==='components'?'name':'number'
    check(!entries.some(entry=>entry.id!==current?.id&&entry[uniqueKey].toLowerCase()===data[uniqueKey].toLowerCase()),
      409,label+' already exists')
    if(field==='components'){
      if(data.departmentId)await verifyDepartments([data.departmentId])
      if(data.leadId)check(data.departmentId&&await User.exists({_id:data.leadId,role:'SUPPORT_AGENT',isActive:true,
        departmentId:data.departmentId}),422,'Select an active lead from the component department')
    }
    if(current)current.set(data)
    else entries.push(data)
    if(field==='components')(item.pending??=[]).push(projectJob(item,req.user,'projectUpdated'))
    await changed(req,item,label+(current?' updated':' added'))
    res.status(current?200:201).json({id:current?.id??entries.at(-1).id})
  })
  router.post('/:id/'+field,admin,save)
  router.put('/:id/'+field+'/:entryId',admin,save)
}
router.post('/:id/documents',admin,upload,serialized(async(req,res)=>{
  const item=await load(req)
  const {visibility}=z.strictObject({visibility:z.enum(['PUBLIC','INTERNAL']).default('INTERNAL')}).parse(req.body??{})
  check(req.files?.length,400,'Select at least one document')
  check(await Attachment.countDocuments({projectId:item._id,removedAt:null})+req.files.length<=100,422,'Project document limit reached')
  await withFiles(req,{projectId:item._id},visibility,async ids=>{
    item.attachments.push(...ids)
    await changed(req,item,'Project documents uploaded')
  })
  res.status(201).json({id:item.id})
}))
router.get('/:id/documents/:fileId',async(req,res)=>{
  const item=await load(req)
  const fileId=id.parse(req.params.fileId)
  check(item.attachments.some(file=>file.equals(fileId)),404,'Document not found')
  const file=await Attachment.findOne({_id:fileId,projectId:item._id,removedAt:null,
    ...(req.user.role==='CUSTOMER'?{visibility:'PUBLIC'}:{})}).select('+content')
  check(file,404,'Document not found')
  res.attachment(file.originalName).type(file.mimeType).send(file.content)
})
router.delete('/:id/documents/:fileId',admin,serialized(async(req,res)=>{
  const item=await load(req)
  const fileId=id.parse(req.params.fileId)
  check(item.attachments.some(file=>file.equals(fileId)),404,'Document not found')
  check(!await Project.exists({_id:{$ne:item._id},attachments:fileId})&&!await Ticket.exists({attachments:fileId})&&
    !await Comment.exists({attachments:fileId}),409,'This document is referenced by another record')
  const removed=await Attachment.updateOne({_id:fileId,projectId:item._id,removedAt:null},
    {$set:{removedAt:new Date(),removedBy:req.user._id},$unset:{content:1}})
  check(removed.modifiedCount,404,'Document not found')
  req.app.locals.live?.projectChanged?.(item.id)
  res.status(204).end()
}))
export default router
