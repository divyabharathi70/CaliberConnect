import {randomUUID} from 'node:crypto'
import {Router} from 'express'
import {z} from 'zod'
import {authenticate,authorize,check} from '../middleware/auth.js'
import {upload,withFiles,publicFiles} from '../middleware/files.js'
import {serialized} from '../services/routing.js'
import {id} from '../validators/directory.js'
import {CustomerFeedback,Attachment} from '../models/conversation.js'
import {Notification} from '../models/notification.js'
import {Ticket} from '../models/ticket.js'
import {Company,User} from '../models/accounts.js'
import {scope} from '../services/tickets.js'

const router=Router()
const admin=authorize('ADMIN')
const categories=['Technical Support','Product Experience','Service Quality','Knowledge Base','Feature Request','General Feedback']
const statuses=['NEW','IN_REVIEW','REPLIED','RESOLVED']
const view={path:'attachments',match:{removedAt:null},select:'originalName mimeType size uploadedBy visibility'}
function customerWhere(user){return user.role==='ADMIN'?{}:{customerId:user._id}}
async function record(req){
  const item=await CustomerFeedback.findOne({_id:id.parse(req.params.id),...customerWhere(req.user)})
    .populate('customerId','name email phone designation companyId createdAt approvalStatus isActive')
    .populate('companyId','companyName').populate('ticketId','ticketNumber subject')
    .populate({path:'attachments',...view}).populate({path:'messages.attachments',...view})
    .populate('messages.senderId','name role')
  check(item,404,'Feedback not found')
  return item
}
async function notify(user,type,title,message,item,live){
  if(!user)return
  const n=await Notification.create({eventId:randomUUID(),userId:user._id,feedbackId:item._id,
    type,title,number:'FB-'+item.id.slice(-8).toUpperCase(),message,timestamp:new Date()})
  await live?.notify(user.id,n)
}
async function admins(){return User.find({role:'ADMIN',isActive:true}).select('_id name')}

router.use(authenticate)
router.use((req,res,next)=>{check(['CUSTOMER','ADMIN'].includes(req.user.role),403,'Feedback access denied');next()})
router.get('/customer-feedback',async(req,res)=>{
  const q=z.strictObject({page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(10),
    status:z.enum(statuses).optional(),category:z.enum(categories).optional(),rating:z.coerce.number().int().min(1).max(5).optional(),
    search:z.string().trim().max(100).default(''),from:z.iso.date().optional(),to:z.iso.date().optional()}).parse(req.query)
  const where={...customerWhere(req.user),...(q.status?{status:q.status}:{}),...(q.category?{category:q.category}:{}),...(q.rating?{rating:q.rating}:{}),
    ...(q.from||q.to?{createdAt:{...(q.from?{$gte:new Date(q.from+'T00:00:00.000Z')}:{}),...(q.to?{$lte:new Date(q.to+'T23:59:59.999Z')}:{})}}:{})}
  if(req.user.role==='ADMIN'&&q.search){
    const rx=new RegExp(q.search.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i')
    const customerIds=await User.distinct('_id',{role:'CUSTOMER',$or:[{name:rx},{email:rx}]})
    const companyIds=await Company.distinct('_id',{companyName:rx})
    const companyCustomerIds=await User.distinct('_id',{role:'CUSTOMER',companyId:{$in:companyIds}})
    const itemsFilter={$or:[{subject:rx},{description:rx},{customerId:{$in:[...customerIds,...companyCustomerIds]}}]}
    Object.assign(where,itemsFilter)
  }
  const [items,total,summary]=await Promise.all([
    CustomerFeedback.find(where).select('subject category rating status createdAt customerId companyId ticketId messages.senderRole').sort({createdAt:-1,_id:-1}).skip((q.page-1)*q.limit).limit(q.limit)
      .populate('customerId','name email companyId').populate('companyId','companyName').populate('ticketId','ticketNumber subject'),
    CustomerFeedback.countDocuments(where),
    Promise.all(statuses.map(async status=>[status,await CustomerFeedback.countDocuments(customerWhere(req.user).customerId?{...customerWhere(req.user),status}:{status})]))
  ])
  const counts=Object.fromEntries(summary)
  res.json({items:items.map(item=>({...item.toObject(),hasAdminReply:item.messages.some(message=>message.senderRole==='ADMIN')})),total,page:q.page,limit:q.limit,summary:{...counts,TOTAL:statuses.reduce((sum,status)=>sum+counts[status],0)}})
})
router.post('/customer-feedback',authorize('CUSTOMER'),upload,serialized(async(req,res)=>{
  const data=z.strictObject({subject:z.string().trim().min(3).max(160),category:z.enum(categories),description:z.string().trim().min(10).max(4000),
    rating:z.coerce.number().int().min(1).max(5),ticketId:z.string().regex(/^[a-f0-9]{24}$/i).optional().or(z.literal(''))}).parse(req.body)
  const customer=await User.findOne({_id:req.user._id,role:'CUSTOMER',isActive:true,approvalStatus:'APPROVED'}).select('companyId')
  check(customer,403,'An active approved customer account is required')
  let ticketId
  if(data.ticketId){const ticket=await Ticket.findOne({...scope(req.user),_id:data.ticketId});check(ticket,404,'Related ticket not found');ticketId=ticket._id}
  const item=await CustomerFeedback.create({customerId:req.user._id,companyId:customer.companyId,subject:data.subject,category:data.category,
    description:data.description,rating:data.rating,ticketId,messages:[]})
  try{
    if(req.files?.length)await withFiles(req,{feedbackId:item._id},'PUBLIC',async attachments=>{
      item.attachments=attachments;return item.save()
    })
  }catch(error){await CustomerFeedback.deleteOne({_id:item._id});throw error}
  await Promise.all((await admins()).map(user=>notify(user,'feedback','New customer feedback',item.subject,item,req.app.locals.live)))
  req.app.locals.live?.directoryChanged?.()
  res.status(201).json(await record({...req,params:{id:item.id}}))
}))
router.get('/customer-feedback/:id',async(req,res)=>res.json(await record(req)))
router.get('/customer-feedback/:id/attachments/:attachmentId',async(req,res)=>{
  const item=await CustomerFeedback.findOne({_id:id.parse(req.params.id),...customerWhere(req.user)})
  check(item,404,'Feedback not found')
  const fileId=id.parse(req.params.attachmentId)
  check(item.attachments.some(value=>value.equals(fileId))||item.messages.some(message=>message.attachments.some(value=>value.equals(fileId))),404,'File not found')
  const file=await Attachment.findOne({feedbackId:item._id,_id:fileId,removedAt:null}).select('+content')
  check(file,404,'File not found')
  res.attachment(file.originalName).type('application/octet-stream').send(file.content)
})
router.post('/customer-feedback/:id/messages',upload,serialized(async(req,res)=>{
  const input=z.strictObject({message:z.string().trim().min(1).max(4000)}).parse(req.body)
  const item=await CustomerFeedback.findOne({_id:id.parse(req.params.id),...customerWhere(req.user)})
  check(item,404,'Feedback not found')
  check(item.status!=='RESOLVED'||req.user.role==='ADMIN',409,'Feedback is resolved. Ask Admin to reopen it before replying.')
  const nextStatus=req.user.role==='ADMIN'?'REPLIED':'IN_REVIEW'
  const add=async attachments=>{
    item.messages.push({senderId:req.user._id,senderName:req.user.name,senderRole:req.user.role,message:input.message,attachments})
    item.status=nextStatus;item.lastRepliedBy=req.user._id;item.lastRepliedAt=new Date()
    if(req.user.role==='ADMIN')item.resolvedAt=undefined
    await item.save()
  }
  if(req.files?.length){
    const latest=await withFiles(req,{feedbackId:item._id},'PUBLIC',async attachments=>{await add(attachments);return true})
    void latest
  }else await add([])
  const recipient=req.user.role==='ADMIN'?await User.findById(item.customerId).select('_id name'):await admins()
  const title=req.user.role==='ADMIN'?'Admin replied to your feedback':'Customer replied to feedback'
  const message=item.subject+' · '+input.message.replace(/\s+/g,' ').slice(0,160)
  if(Array.isArray(recipient))await Promise.all(recipient.map(user=>notify(user,'feedbackReply',title,message,item,req.app.locals.live)))
  else await notify(recipient,'feedbackReply',title,message,item,req.app.locals.live)
  req.app.locals.live?.directoryChanged?.()
  res.status(201).json(await record({...req,params:{id:item.id}}))
}))
router.patch('/customer-feedback/:id/status',admin,serialized(async(req,res)=>{
  const {status}=z.strictObject({status:z.enum(statuses)}).parse(req.body)
  const item=await CustomerFeedback.findById(id.parse(req.params.id));check(item,404,'Feedback not found')
  item.status=status;item.resolvedAt=status==='RESOLVED'?new Date():undefined
  await item.save()
  req.app.locals.live?.directoryChanged?.()
  res.json(await record({...req,params:{id:item.id}}))
}))
export default router
