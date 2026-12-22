import {serialized,candidates} from '../services/routing.js'
import {Router} from 'express'
import {z} from 'zod'
import {authenticate,authorize,check} from '../middleware/auth.js'
import {User} from '../models/accounts.js'
import {Ticket,visibleTicket} from '../models/ticket.js'
import {Feedback} from '../models/conversation.js'

import {cached} from '../config/redis.js'
import {id} from '../validators/directory.js'
import {scope} from '../services/tickets.js'

const router=Router()
const admin=authorize('ADMIN')
const agent=authorize('SUPPORT_AGENT')
const active={$nin:['RESOLVED','CLOSED']}
const empty=z.strictObject({})
const availability=z.strictObject({status:z.enum(['Available','Busy','Away','Unavailable'])})

router.get('/feedback',authenticate,admin,async(req,res)=>{
  const {page,limit,rating}=z.strictObject({
    page:z.coerce.number().int().min(1).max(100000).default(1),
    limit:z.coerce.number().int().min(1).max(100).default(10),
    rating:z.coerce.number().int().min(1).max(5).optional()
  }).parse(req.query)
  const where=rating===undefined?{}:{rating}
  const [items,total]=await Promise.all([
    Feedback.find(where).sort({createdAt:-1,_id:-1}).skip((page-1)*limit).limit(limit)
      .populate('customerId','name email').populate('ticketId','ticketNumber subject status'),
    Feedback.countDocuments(where)
  ])
  res.json({items,total,page,limit})
})

router.get('/agents/availability',authenticate,async(req,res)=>{
  empty.parse(req.query)
  check(req.user.role!=='CUSTOMER',403,'Access denied')
  const ids=req.user.role==='ADMIN'
    ?(await User.distinct('_id',{role:'SUPPORT_AGENT',isActive:true})).map(String)
    :[req.user.id]
  res.json(await req.app.locals.store.presence(ids))
})
router.patch('/agents/availability',authenticate,agent,serialized(async(req,res)=>{
  empty.parse(req.query)
  const {status}=availability.parse(req.body)
  check(await req.app.locals.live?.availability(req.user.id,status),409,'Reconnect before changing availability.')
  await User.updateOne({_id:req.user.id},{$set:{availability:status}})
  req.app.locals.store?.invalidate('dashboard')
  res.json({status})
}))

async function summary(req,res){
  empty.parse(req.query)
  const {role,_id}=req.user
  const match=role==='SUPPORT_AGENT'?{...visibleTicket,assignedAgentId:_id}:scope(req.user)
  const key=role+':'+(role==='ADMIN'?'all':_id)
  const data=await cached(req,res,'dashboard',key,30,async()=>{
    const groups=await Ticket.aggregate([{$match:match},{$group:{_id:'$status',count:{$sum:1}}}])
    const counts=Object.fromEntries(groups.map(g=>[g._id,g.count]))
    const total=groups.reduce((sum,g)=>sum+g.count,0)
    return {total,counts}
  })
  res.json(data)
}
router.get('/analytics/admin',authenticate,admin,summary)
router.get('/analytics/agent',authenticate,agent,summary)
router.get('/analytics/customer',authenticate,authorize('CUSTOMER'),summary)

router.get('/assignment-options/:id',authenticate,admin,async(req,res)=>{
  empty.parse(req.query)
  const ticket=await Ticket.findOne({...visibleTicket,_id:id.parse(req.params.id)})
  check(ticket,404,'Ticket not found')
  const {agents,departments}=await candidates()
  const available=agents.filter(a=>!ticket.assignedAgentId?.equals(a._id))
  const suggestion=available.find(a=>a.eligible&&ticket.departmentId?.equals(a.department))
  res.json({agents:available,departments,suggestion:suggestion?._id??null})
})
export default router

