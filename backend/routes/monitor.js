import {Router} from 'express'
import {z} from 'zod'
import {Policy} from '../models/support.js'
import {Ticket} from '../models/ticket.js'
import {authorize,check} from '../middleware/auth.js'
import {scope} from '../services/tickets.js'
import {active,defaults,warningMs,targets} from '../services/sla.js'
import {priorities} from '../validators/ticket.js'

const router=Router()
router.use((req,res,next)=>{check(req.user.role!=='CUSTOMER',403,'Staff only');next()})
router.get('/settings',authorize('ADMIN'),async(req,res)=>{
  z.strictObject({}).parse(req.query)
  const policies=await Policy.find().lean()
  res.json(priorities.map(priority=>policies.find(p=>p.priority===priority)||{priority,response:defaults[priority],resolution:null}))
})
router.put('/settings',authorize('ADMIN'),async(req,res)=>{
  z.strictObject({}).parse(req.query)
  const minutes=z.number().int().min(1).max(525600)
  const data=z.strictObject({priority:z.enum(priorities),response:minutes,resolution:minutes.nullable()}).parse(req.body)
  check(!data.resolution||data.resolution>=data.response,400,'Resolution cannot precede first response')
  res.json(await Policy.findOneAndUpdate({priority:data.priority},data,{upsert:true,returnDocument:'after'}))
})
router.get('/',async(req,res)=>{
  const {page,filter}=z.strictObject({page:z.coerce.number().int().min(1).max(100000).default(1),
    filter:z.enum(['all','soon','late','escalated']).default('all')}).parse(req.query)
  const now=Date.now()
  const where={...scope(req.user),...active}
  if(filter==='escalated')where['history.action']='Escalation'
  const rows=[]
  for await(const t of Ticket.find(where).select('ticketNumber subject priority firstResponseAt responseDeadline resolutionDeadline history').cursor()){
    const deadlines=targets(t).sort((a,b)=>a.due-b.due)
    const first=deadlines[0]
    const state=!first?'met':first.due<=now?'late':first.due<=now+warningMs?'soon':'on track'
    if(['soon','late'].includes(filter)&&filter!==state)continue
    const escalation=t.history.filter(h=>h.action==='Escalation').at(-1)
    rows.push({_id:t.id,number:t.ticketNumber,subject:t.subject,priority:t.priority,state,
      firstResponseAt:t.firstResponseAt,deadlines,escalation})
  }
  rows.sort((a,b)=>(a.deadlines[0]?.due??Infinity)-(b.deadlines[0]?.due??Infinity))
  res.json({items:rows.slice((page-1)*15,page*15),total:rows.length})
})
export default router
