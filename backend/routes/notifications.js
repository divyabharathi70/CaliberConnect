import {Router} from 'express'
import {z} from 'zod'
import {authenticate,check} from '../middleware/auth.js'
import {Notification} from '../models/notification.js'
import {Ticket} from '../models/ticket.js'
import {Project} from '../models/directory.js'
import {projectScope} from '../services/projects.js'
import {scope} from '../services/tickets.js'
import {liveCollaboration} from '../services/collaboration.js'
import {id} from '../validators/directory.js'

const router=Router()
router.use(authenticate,async(req,res,next)=>{
  req.inbox={userId:req.user.id,deletedAt:null}
  if(req.method!=='DELETE'){
    const [ids,projectIds,feedbackIds]=await Promise.all([
      Notification.distinct('ticketId',req.inbox),
      Notification.distinct('projectId',req.inbox),
      Notification.distinct('feedbackId',req.inbox)
    ])
    const [tickets,projects,collaborations]=await Promise.all([
      Ticket.distinct('_id',{...scope(req.user),_id:{$in:ids}}),
      projectIds.length?Project.distinct('_id',{$and:[await projectScope(req.user),{_id:{$in:projectIds}}]}):[],
      req.user.role==='SUPPORT_AGENT'?Ticket.distinct('_id',{_id:{$in:ids},collaborators:{$elemMatch:{agentId:req.user._id,status:{$in:liveCollaboration}}}}):[]
    ])
    const feedbacks=req.user.role==='ADMIN'?feedbackIds:req.user.role==='CUSTOMER'?feedbackIds:[]
    req.inbox.$or=[{ticketId:{$in:[...new Set([...tickets,...collaborations].map(String))]}},{projectId:{$in:projects}},{feedbackId:{$in:feedbacks}}]
  }
  if(req.method==='PATCH'||req.method==='DELETE'){
    z.strictObject({}).parse(req.query)
    z.strictObject({}).parse(req.body??{})
  }
  next()
})
router.get('/',async(req,res)=>{
  const {page,limit,unread}=z.strictObject({
    page:z.coerce.number().int().min(1).max(100000).default(1),
    limit:z.coerce.number().int().min(1).max(100).default(10),
    unread:z.enum(['true','false']).optional()
  }).parse(req.query)
  const unseen={...req.inbox,isRead:false}
  const where=unread==='true'?unseen:req.inbox
  const [items,total,unreadCount]=await Promise.all([
    Notification.find(where).select('ticketId projectId feedbackId number title message replyPreview timestamp type isRead')
      .sort({timestamp:-1,_id:-1}).skip((page-1)*limit).limit(limit),
    Notification.countDocuments(where),Notification.countDocuments(unseen)
  ])
  res.json({items,total,unreadCount,page,limit})
})
router.patch('/read-all',async(req,res)=>{
  const result=await Notification.updateMany({...req.inbox,isRead:false},{isRead:true})
  req.app.locals.live?.read(req.user.id)
  res.json({updated:result.modifiedCount})
})
router.patch('/:id/read',async(req,res)=>{
  const result=await Notification.updateOne({...req.inbox,_id:id.parse(req.params.id)},{isRead:true})
  check(result.matchedCount,404,'Notification not found')
  req.app.locals.live?.read(req.user.id)
  res.json({updated:result.modifiedCount})
})
router.delete('/',async(req,res)=>{
  const result=await Notification.updateMany(req.inbox,{$set:{deletedAt:new Date()}})
  req.app.locals.live?.read(req.user.id)
  res.json({removed:result.modifiedCount})
})
router.delete('/:id',async(req,res)=>{
  const result=await Notification.updateOne({...req.inbox,_id:id.parse(req.params.id)},{$set:{deletedAt:new Date()}})
  check(result.modifiedCount,404,'Notification not found')
  req.app.locals.live?.read(req.user.id)
  res.status(204).end()
})
export default router
