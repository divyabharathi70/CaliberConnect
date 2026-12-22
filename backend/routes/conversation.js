import {job} from '../models/notification.js'
import {Router} from 'express'
import {z} from 'zod'
import {Ticket} from '../models/ticket.js'
import {Comment,Attachment,Feedback} from '../models/conversation.js'
import {Project} from '../models/directory.js'
import {authorize,check} from '../middleware/auth.js'
import {upload,withFiles,publicFiles} from '../middleware/files.js'
import {scope} from '../services/tickets.js'
import {serialized,activeStatus} from '../services/routing.js'
import {id} from '../validators/directory.js'
import {canDiscussInternally,findTicketAccess,isPrimary} from '../services/collaboration.js'

const router=Router({mergeParams:true})
router.use(async(req,res,next)=>{
  if(!/^\/(comments|feedback|attachments)(\/|$)/.test(req.path))return next('router')
  const ticket=req.user.role==='SUPPORT_AGENT'
    ?await findTicketAccess(req.user,id.parse(req.params.id),{includeDeleted:req.method==='GET'})
    :await Ticket.findOne({...scope(req.user),_id:id.parse(req.params.id),...(req.method==='GET'&&req.user.role==='ADMIN'?{}:{deletedAt:null})})
  check(ticket,404,'Ticket not found')
  req.ticket=ticket
  req.visible={ticketId:ticket.id,...(req.user.role==='CUSTOMER'?{visibility:'PUBLIC'}:{})}
  next()
})

const message=z.strictObject({
  message:z.string().trim().min(1).max(4000),
  visibility:z.enum(['PUBLIC','INTERNAL']).default('PUBLIC')
})
router.post('/comments',(req,res,next)=>{
  const {user,ticket}=req
  check(!['CLOSED','CANCELLED'].includes(ticket.status),422,'This ticket is read-only')
  next()
},upload,serialized(async(req,res)=>{
  const data=message.parse(req.body)
  const {user}=req
  const ticket=await Ticket.findOne({...scope(user),_id:req.ticket._id})
  check(ticket,404,'Ticket not found')
  check(!['CLOSED','CANCELLED'].includes(ticket.status),422,'This ticket is read-only')
  const internal=data.visibility==='INTERNAL'
  if(internal)check(canDiscussInternally(ticket,user),403,'Internal notes are limited to ticket collaborators and administrators')
  else check(user.role!=='SUPPORT_AGENT'||isPrimary(ticket,user),403,'Only the assigned agent can reply')
  const item=await withFiles(req,ticket.id,data.visibility,attachments=>Comment.create({
    ...data,attachments,pending:internal?undefined:[job(ticket,user,'reply',data.message)],ticketId:ticket.id,senderId:user.id,senderName:user.name,role:user.role
  }))
  if(!internal){
    const update={$max:{updatedAt:item.createdAt}}
    if(user.role==='SUPPORT_AGENT')update.$min={firstResponseAt:item.createdAt}
    await Ticket.updateOne({_id:ticket.id},update,{timestamps:false})
    req.app.locals.store?.invalidate('dashboard')
  }
  req.app.locals.live?.publish(ticket,['message:new'],user.id,internal)
  await item.populate(publicFiles)
  res.status(201).json(item.toObject({transform:(_,data)=>{delete data.pending;return data}}))
}))
router.get('/comments',async(req,res)=>{
  const {page,visibility}=z.strictObject({
    page:z.coerce.number().int().min(1).max(100000).default(1),
    visibility:z.enum(['PUBLIC','INTERNAL']).default('PUBLIC')
  }).parse(req.query)
  check(visibility==='PUBLIC'||req.user.role!=='CUSTOMER',403,'Internal notes are staff only')
  check(visibility!=='INTERNAL'||canDiscussInternally(req.ticket,req.user),403,'Internal notes are limited to ticket collaborators and administrators')
  const where={...req.visible,visibility}
  const items=await Comment.find(where).select('-pending').sort({_id:-1}).skip((page-1)*25).limit(26).populate(publicFiles)
  res.json({items:items.slice(0,25).reverse(),more:items.length>25})
})

router.get('/attachments/:fileId',async(req,res)=>{
  const fileId=id.parse(req.params.fileId)
  const linked=req.ticket.attachments.some(v=>v.equals(fileId)) ||
    await Comment.exists({...req.visible,attachments:fileId})
  check(linked,404,'File not found')
  const file=await Attachment.findOne({...req.visible,_id:fileId,removedAt:null}).select('+content')
  check(file,404,'File not found')
  res.attachment(file.originalName).type('application/octet-stream').send(file.content)
})
router.delete('/attachments/:fileId',serialized(async(req,res)=>{
  z.strictObject({}).parse(req.query)
  const fileId=id.parse(req.params.fileId)
  const {user}=req
  const ticket=await Ticket.findOne({...scope(user),_id:req.ticket._id})
  check(ticket,404,'Ticket not found')
  const file=await Attachment.findOne({ticketId:ticket._id,_id:fileId,removedAt:null,visibility:'PUBLIC',uploadedBy:user._id})
  check(file,404,'File not found')
  const onTicket=ticket.attachments.some(file=>file.equals(fileId))
  const comments=await Comment.find({attachments:fileId}).select('ticketId senderId visibility').limit(2)
  const ownComment=comments.length===1&&comments[0].ticketId.equals(ticket._id)&&
    comments[0].senderId.equals(user._id)&&comments[0].visibility==='PUBLIC'
  const eligible=user.role==='CUSTOMER'?ticket.status==='OPEN'&&!ticket.assignedAgentId&&(onTicket||ownComment):
    user.role==='SUPPORT_AGENT'&&user._id.equals(ticket.assignedAgentId)&&activeStatus.$in.includes(ticket.status)&&!onTicket&&ownComment
  check(eligible,409,'This attachment must remain with the ticket')
  check(comments.length<=Number(!onTicket)&&!await Ticket.exists({_id:{$ne:ticket._id},attachments:fileId})&&
    !await Project.exists({attachments:fileId}),409,'This attachment is referenced by another record')
  const removed=await Attachment.updateOne({_id:fileId,removedAt:null},
    {$set:{removedAt:new Date(),removedBy:user._id},$unset:{content:1}})
  check(removed.modifiedCount,404,'File not found')
  req.app.locals.live?.publish(ticket,['message:new','ticket:updated'],user.id)
  res.status(204).end()
}))

router.get('/feedback',async(req,res)=>{
  res.json(await Feedback.findOne({ticketId:req.ticket.id}))
})
router.post('/feedback',authorize('CUSTOMER'),serialized(async(req,res)=>{
  const ticket=await Ticket.findOne({...scope(req.user),_id:req.ticket._id})
  check(ticket,404,'Ticket not found')
  check(ticket.status==='CLOSED',422,'Feedback requires a closed ticket')
  const data=z.strictObject({rating:z.number().int().min(1).max(5),comment:z.string().trim().max(1000).default('')}).parse(req.body)
  try{
    const feedback=await Feedback.create({...data,ticketId:req.ticket.id,customerId:req.user.id})
    req.app.locals.live?.publish(req.ticket,['ticket:updated'],req.user.id)
    res.status(201).json(feedback)
  }catch(error){
    check(error.code!==11000,409,'This ticket already has feedback')
    throw error
  }
}))
export default router




