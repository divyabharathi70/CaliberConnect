import {Router} from 'express'
import {z} from 'zod'
import {Ticket} from '../models/ticket.js'
import {Comment,Attachment} from '../models/conversation.js'
import {InvestigationNote} from '../models/collaboration.js'
import {User} from '../models/accounts.js'
import {Department} from '../models/directory.js'
import {check} from '../middleware/auth.js'
import {id} from '../validators/directory.js'
import {upload,withFiles,publicFiles} from '../middleware/files.js'
import {candidates,serialized} from '../services/routing.js'
import {acceptedCollaboration,canAccessCollaboration,canDiscussInternally,canManageCollaboration,
  findTicketAccess,hasCollaboration,isPrimary,logCollaboration} from '../services/collaboration.js'
import {collaborationJob} from '../models/notification.js'

const router=Router({mergeParams:true})
const empty=z.strictObject({})
const messageSchema=z.strictObject({message:z.string().trim().min(1).max(4000)})
const noteSchema=z.strictObject({technicalFindings:z.string().trim().min(1).max(4000),
  investigationSteps:z.string().trim().min(1).max(4000),identifiedCause:z.string().trim().max(2000).default(''),
  suggestedNextAction:z.string().trim().max(2000).default('')})
const editableNote=z.strictObject({technicalFindings:z.string().trim().min(1).max(4000),
  investigationSteps:z.string().trim().min(1).max(4000),identifiedCause:z.string().trim().max(2000),
  suggestedNextAction:z.string().trim().max(2000)})
const terminal=['RESOLVED','CLOSED','CANCELLED']
const activeCollaborator=['INVITED','ACCEPTED','ACTIVE','COMPLETED']
const userView={path:'collaborators.agentId',select:'name email departmentId',populate:{path:'departmentId',select:'name'}}

router.use(async(req,res,next)=>{
  const ticketId=id.parse(req.params.id)
  const ticket=await findTicketAccess(req.user,ticketId)
  check(ticket&&req.user.role!=='CUSTOMER'&&canAccessCollaboration(ticket,req.user),404,'Ticket collaboration not found')
  req.ticket=ticket
  next()
})

function participant(ticket,agentId){return ticket.collaborators.find(item=>item.agentId.equals(agentId))}
function requireDiscuss(ticket,user,write=false){
  check(canDiscussInternally(ticket,user),403,'Accept the collaboration invitation before accessing internal collaboration.')
  if(write&&user.role==='SUPPORT_AGENT'&&!isPrimary(ticket,user))
    check(hasCollaboration(ticket,user,['ACCEPTED','ACTIVE']),403,'Your collaboration is not active.')
}
function activity(ticket,user,action,details){logCollaboration(ticket,user,action,details)}
function live(req,ticket,...events){void req.app.locals.live?.collaboration(ticket.id,events)}
function saveTicket(ticket){return ticket.save().catch(error=>{
  check(error.name!=='VersionError',409,'This ticket changed. Refresh before trying again.')
  throw error
})}

router.get('/',async(req,res)=>{
  const ticket=await Ticket.findById(req.ticket._id).populate('assignedAgentId','name email departmentId')
    .populate({path:'assignedAgentId',populate:{path:'departmentId',select:'name'}}).populate(userView)
  const collaborators=ticket.collaborators.map(item=>({agent:item.agentId,status:item.status,reason:item.reason,
    invitedAt:item.invitedAt,respondedAt:item.respondedAt,joinedAt:item.joinedAt,completedAt:item.completedAt,
    invitedBy:item.invitedBy}))
  res.json({ticketId:ticket.id,primaryAssignee:ticket.assignedAgentId,collaborators,
    canManage:canManageCollaboration(ticket,req.user),canDiscuss:canDiscussInternally(ticket,req.user),
    currentStatus:participant(ticket,req.user._id)?.status??(isPrimary(ticket,req.user)?'PRIMARY':undefined)})
})

router.get('/agents',async(req,res)=>{
  check(canManageCollaboration(req.ticket,req.user),403,'Only the primary assignee or an administrator can invite collaborators.')
  const {search,departmentId}=z.strictObject({search:z.string().trim().max(100).optional(),departmentId:id.optional()}).parse(req.query)
  const {agents,departments}=await candidates()
  const names=new Map(departments.map(item=>[item.id,item.name]))
  const presence=await req.app.locals.store?.presence(agents.map(agent=>agent._id))??{}
  const literal=search?new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'):undefined
  const current=new Set(req.ticket.collaborators.filter(item=>activeCollaborator.includes(item.status)).map(item=>String(item.agentId)))
  const items=agents.filter(agent=>(!departmentId||agent.department===departmentId)&&(!literal||literal.test(agent.name)))
    .map(agent=>({...agent,departmentName:names.get(agent.department)??'Department unavailable',onlineStatus:presence[agent._id]??'Offline',alreadyCollaborating:current.has(agent._id)}))
  res.json({items})
})

router.post('/invitations',serialized(async(req,res)=>{
  const input=z.strictObject({agentIds:z.array(id).min(1).max(10).refine(values=>new Set(values).size===values.length,'Choose each agent once.'),
    reason:z.string().trim().max(500).default('')}).parse(req.body)
  const ticket=await Ticket.findById(req.ticket._id)
  check(canManageCollaboration(ticket,req.user),403,'Only the primary assignee or an administrator can invite collaborators.')
  check(!terminal.includes(ticket.status),422,'Collaboration cannot be changed on a resolved or closed ticket.')
  check(!input.agentIds.some(value=>ticket.assignedAgentId?.equals(value)),422,'The primary assignee cannot also be a collaborator.')
  const options=await candidates()
  const eligible=new Map(options.agents.filter(agent=>agent.eligible).map(agent=>[agent._id,agent]))
  const selected=input.agentIds.map(agentId=>eligible.get(agentId))
  check(selected.every(Boolean),422,'Choose active agents who are available and below their workload limit.')
  for(const agentId of input.agentIds){
    const previous=participant(ticket,agentId)
    check(!previous||['DECLINED','REMOVED'].includes(previous.status),409,'One or more agents are already invited or collaborating.')
  }
  const now=new Date()
  for(const agentId of input.agentIds){
    const previous=participant(ticket,agentId)
    if(previous){
      Object.assign(previous,{status:'INVITED',invitedBy:req.user._id,reason:input.reason,invitedAt:now,
        respondedAt:undefined,joinedAt:undefined,completedAt:undefined,removedAt:undefined})
    }else ticket.collaborators.push({agentId,status:'INVITED',invitedBy:req.user._id,reason:input.reason,invitedAt:now})
    const agent=selected.find(item=>item._id===agentId)
    activity(ticket,req.user,'Collaboration requested',`${agent?.name??'Agent'}${input.reason?': '+input.reason:''}`)
    ticket.pending??=[]
    ticket.pending.push(collaborationJob(ticket,req.user,agentId,'collaborationInvited',input.reason))
  }
  await saveTicket(ticket)
  req.app.locals.store?.invalidate('dashboard')
  live(req,ticket,'collaboration:invited','collaboration:updated')
  res.status(201).json({collaborators:ticket.collaborators})
}))

router.post('/invitations/:agentId/respond',serialized(async(req,res)=>{
  const agentId=id.parse(req.params.agentId)
  const {decision}=z.strictObject({decision:z.enum(['ACCEPTED','DECLINED'])}).parse(req.body)
  check(req.user.role==='SUPPORT_AGENT'&&req.user._id.equals(agentId),403,'Only the invited agent can respond.')
  const ticket=await Ticket.findById(req.ticket._id),item=participant(ticket,agentId)
  check(item?.status==='INVITED',409,'This invitation is no longer pending.')
  check(!terminal.includes(ticket.status),422,'This ticket is no longer accepting collaboration.')
  item.status=decision;item.respondedAt=new Date();if(decision==='ACCEPTED')item.joinedAt=new Date()
  activity(ticket,req.user,decision==='ACCEPTED'?'Invitation accepted':'Invitation declined',req.user.name)
  if(ticket.assignedAgentId){
    ticket.pending??=[]
    ticket.pending.push(collaborationJob(ticket,req.user,ticket.assignedAgentId,decision==='ACCEPTED'?'collaborationAccepted':'collaborationDeclined'))
  }
  await saveTicket(ticket)
  if(decision==='ACCEPTED')live(req,ticket,'collaboration:accepted','collaboration:agent-added','collaboration:updated')
  else live(req,ticket,'collaboration:declined','collaboration:updated')
  res.json({status:item.status})
}))

router.patch('/participants/:agentId/status',serialized(async(req,res)=>{
  const agentId=id.parse(req.params.agentId)
  const {status}=z.strictObject({status:z.enum(['ACTIVE','COMPLETED'])}).parse(req.body)
  check(req.user.role==='SUPPORT_AGENT'&&req.user._id.equals(agentId),403,'Agents can update only their own collaboration status.')
  const ticket=await Ticket.findById(req.ticket._id),item=participant(ticket,agentId)
  check(item&&['ACCEPTED','ACTIVE'].includes(item.status),409,'Accept the invitation before updating collaboration status.')
  check(!terminal.includes(ticket.status),422,'This ticket is no longer accepting collaboration updates.')
  check(status!=='ACTIVE'||item.status==='ACCEPTED',409,'This investigation is already active.')
  check(status!=='COMPLETED'||item.status==='ACTIVE',409,'Start the investigation before completing it.')
  item.status=status
  if(status==='ACTIVE')item.joinedAt??=new Date()
  if(status==='COMPLETED')item.completedAt=new Date()
  activity(ticket,req.user,status==='ACTIVE'?'Agent started investigation':'Agent completed investigation',req.user.name)
  if(status==='COMPLETED'&&ticket.assignedAgentId){
    ticket.pending??=[]
    ticket.pending.push(collaborationJob(ticket,req.user,ticket.assignedAgentId,'collaborationCompleted'))
    const remaining=ticket.collaborators.filter(member=>!['DECLINED','REMOVED'].includes(member.status))
    if(remaining.length&&remaining.every(member=>member.status==='COMPLETED'))
      ticket.pending.push(collaborationJob(ticket,req.user,ticket.assignedAgentId,'collaborationAllCompleted'))
  }
  await saveTicket(ticket)
  live(req,ticket,status==='COMPLETED'?'collaboration:completed':'collaboration:updated')
  res.json({status:item.status})
}))

router.delete('/participants/:agentId',serialized(async(req,res)=>{
  empty.parse(req.body??{})
  const agentId=id.parse(req.params.agentId),ticket=await Ticket.findById(req.ticket._id)
  check(canManageCollaboration(ticket,req.user),403,'Only the primary assignee or an administrator can remove a collaborator.')
  const item=participant(ticket,agentId)
  check(item&&activeCollaborator.includes(item.status),404,'Collaborator not found.')
  item.status='REMOVED';item.removedAt=new Date()
  const agent=await User.findById(agentId).select('name')
  activity(ticket,req.user,'Agent removed',agent?.name??'Collaborator')
  ticket.pending??=[];ticket.pending.push(collaborationJob(ticket,req.user,agentId,'collaborationRemoved'))
  await saveTicket(ticket)
  void req.app.locals.live?.collaboration(ticket.id,['collaboration:agent-removed'],agentId)
  live(req,ticket,'collaboration:updated')
  res.status(204).end()
}))

router.get('/messages',async(req,res)=>{
  requireDiscuss(req.ticket,req.user)
  const {page}=z.strictObject({page:z.coerce.number().int().min(1).max(100000).default(1)}).parse(req.query)
  const items=await Comment.find({ticketId:req.ticket._id,visibility:'INTERNAL'}).sort({_id:1})
    .skip((page-1)*50).limit(51).populate(publicFiles)
  res.json({items:items.slice(0,50)})
})

router.post('/messages',upload,serialized(async(req,res)=>{
  const input=messageSchema.parse(req.body)
  const ticket=await Ticket.findById(req.ticket._id)
  requireDiscuss(ticket,req.user,true)
  check(!terminal.includes(ticket.status),422,'This ticket is read-only.')
  const item=await withFiles(req,ticket.id,'INTERNAL',attachments=>Comment.create({ticketId:ticket.id,senderId:req.user.id,
    senderName:req.user.name,role:req.user.role,message:input.message,visibility:'INTERNAL',attachments}))
  activity(ticket,req.user,'Internal message posted',input.message.slice(0,120))
  await saveTicket(ticket)
  await item.populate(publicFiles)
  live(req,ticket,'collaboration:message','collaboration:updated')
  res.status(201).json(item.toObject())
}))

router.get('/messages/:messageId/attachments/:attachmentId',async(req,res)=>{
  requireDiscuss(req.ticket,req.user)
  const messageId=id.parse(req.params.messageId),attachmentId=id.parse(req.params.attachmentId)
  const message=await Comment.findOne({_id:messageId,ticketId:req.ticket._id,visibility:'INTERNAL',attachments:attachmentId})
  check(message,404,'File not found.')
  const file=await Attachment.findOne({_id:attachmentId,ticketId:req.ticket._id,visibility:'INTERNAL',removedAt:null}).select('+content')
  check(file,404,'File not found.')
  res.attachment(file.originalName).type(file.mimeType).send(file.content)
})

router.get('/notes',async(req,res)=>{
  requireDiscuss(req.ticket,req.user)
  const items=await InvestigationNote.find({ticketId:req.ticket._id,deletedAt:null}).sort({createdAt:-1})
    .populate('authorId','name role').populate(publicFiles)
  res.json({items})
})

router.post('/notes',upload,serialized(async(req,res)=>{
  const input=noteSchema.parse(req.body),ticket=await Ticket.findById(req.ticket._id)
  requireDiscuss(ticket,req.user,true)
  check(!terminal.includes(ticket.status),422,'This ticket is read-only.')
  let note
  await withFiles(req,{ticketId:ticket.id},'INTERNAL',async attachments=>{
    note=await InvestigationNote.create({...input,ticketId:ticket.id,authorId:req.user._id,attachments})
    activity(ticket,req.user,'Investigation note created',input.identifiedCause||input.technicalFindings.slice(0,120))
    await saveTicket(ticket)
    await Attachment.updateMany({_id:{$in:attachments}},{$set:{collaborationNoteId:note._id}})
    return note
  })
  await note.populate('authorId','name role');await note.populate(publicFiles)
  live(req,ticket,'collaboration:note-added','collaboration:updated')
  res.status(201).json(note)
}))

router.patch('/notes/:noteId',upload,serialized(async(req,res)=>{
  const noteId=id.parse(req.params.noteId),input=editableNote.parse(req.body),ticket=await Ticket.findById(req.ticket._id)
  requireDiscuss(ticket,req.user,true)
  check(!terminal.includes(ticket.status),422,'This ticket is read-only.')
  const note=await InvestigationNote.findOne({_id:noteId,ticketId:ticket._id,deletedAt:null})
  check(note,404,'Investigation note not found.')
  check(req.user.role==='ADMIN'||isPrimary(ticket,req.user)||note.authorId.equals(req.user._id),403,'You cannot edit this investigation note.')
  note.history.push({editorId:req.user._id,editorName:req.user.name,editedAt:new Date(),technicalFindings:note.technicalFindings,
    investigationSteps:note.investigationSteps,identifiedCause:note.identifiedCause,suggestedNextAction:note.suggestedNextAction})
  Object.assign(note,input)
  await withFiles(req,{ticketId:ticket.id,collaborationNoteId:note._id},'INTERNAL',async attachments=>{
    note.attachments.push(...attachments);await note.save()
    activity(ticket,req.user,'Investigation note updated',note.identifiedCause||note.technicalFindings.slice(0,120))
    await saveTicket(ticket)
  })
  await note.populate('authorId','name role');await note.populate(publicFiles)
  live(req,ticket,'collaboration:note-added','collaboration:updated')
  res.json(note)
}))

router.delete('/notes/:noteId',serialized(async(req,res)=>{
  empty.parse(req.body??{})
  const noteId=id.parse(req.params.noteId),ticket=await Ticket.findById(req.ticket._id)
  requireDiscuss(ticket,req.user,true)
  const note=await InvestigationNote.findOne({_id:noteId,ticketId:ticket._id,deletedAt:null})
  check(note,404,'Investigation note not found.')
  check(req.user.role==='ADMIN'||isPrimary(ticket,req.user)||note.authorId.equals(req.user._id),403,'You cannot delete this investigation note.')
  note.deletedAt=new Date();note.deletedBy=req.user._id;await note.save()
  activity(ticket,req.user,'Investigation note deleted',note.identifiedCause||note.technicalFindings.slice(0,120))
  await saveTicket(ticket)
  live(req,ticket,'collaboration:note-added','collaboration:updated')
  res.status(204).end()
}))

router.get('/notes/:noteId/attachments/:attachmentId',async(req,res)=>{
  requireDiscuss(req.ticket,req.user)
  const noteId=id.parse(req.params.noteId),attachmentId=id.parse(req.params.attachmentId)
  const note=await InvestigationNote.findOne({_id:noteId,ticketId:req.ticket._id,deletedAt:null})
  check(note?.attachments.some(item=>item.equals(attachmentId)),404,'File not found.')
  const file=await Attachment.findOne({_id:attachmentId,ticketId:req.ticket._id,collaborationNoteId:noteId,visibility:'INTERNAL',removedAt:null}).select('+content')
  check(file,404,'File not found.')
  res.attachment(file.originalName).type(file.mimeType).send(file.content)
})

router.get('/activity',async(req,res)=>{
  requireDiscuss(req.ticket,req.user)
  const ticket=await Ticket.findById(req.ticket._id).populate('collaborationActivity.actorId','name role')
  const [messages,notes]=await Promise.all([
    Comment.aggregate([{$match:{ticketId:req.ticket._id,visibility:'INTERNAL'}},{$group:{_id:'$senderId',count:{$sum:1}}}]),
    InvestigationNote.aggregate([{$match:{ticketId:req.ticket._id,deletedAt:null}},{$group:{_id:'$authorId',count:{$sum:1}}}])
  ])
  const counts=new Map()
  for(const item of [...messages,...notes])counts.set(String(item._id),(counts.get(String(item._id))??0)+item.count)
  res.json({items:ticket.collaborationActivity,contributions:[...counts].map(([agentId,count])=>({agentId,count}))})
})

export default router
