import {Department} from '../models/directory.js'
import {Router} from 'express'
import {z} from 'zod'
import {Ticket,visibleTicket} from '../models/ticket.js'
import {User,Company} from '../models/accounts.js'
import {Notification} from '../models/notification.js'
import {cached} from '../config/redis.js'
import {warningMs} from '../services/sla.js'
import {activeStatus} from '../services/routing.js'
import {scope} from '../services/tickets.js'
import {customerProjectScope} from '../services/projects.js'

const router=Router()
router.get('/',async(req,res)=>{
  z.strictObject({}).parse(req.query)
  const {role,companyId,_id}=req.user
  const admin=role==='ADMIN'
  const where=role==='SUPPORT_AGENT'?{...visibleTicket,assignedAgentId:_id}:scope(req.user)
  const dataPromise=cached(req,res,'dashboard','overview:'+role+':'+(admin?'all':_id),20,async()=>{
    const group=field=>[{$group:{_id:field,value:{$sum:1}}},{$project:{_id:0,name:'$_id',value:1}},{$sort:{value:-1}}]
    const now=new Date()
    const [stats]=await Ticket.aggregate([{$match:where},{$facet:{
      statuses:group('$status'),priorities:group('$priority'),categories:group('$category'),
      volume:[...group({$dateToString:{format:'%Y-%m-%d',date:'$createdAt'}}),{$sort:{name:-1}},{$limit:30}],
      workload:[{$match:{status:activeStatus,assignedAgentId:{$ne:null}}},...group('$assignedAgentId')],
      resolution:[{$match:{status:{$in:['RESOLVED','CLOSED']},'resolutionDetails.resolvedAt':{$type:'date'}}},
        {$group:{_id:null,average:{$avg:{$subtract:['$resolutionDetails.resolvedAt','$createdAt']}}}}],
      response:[{$match:{status:{$ne:'CANCELLED'},responseDeadline:{$type:'date'},$or:[{firstResponseAt:{$type:'date'}},{responseDeadline:{$lte:now}}]}},
        {$group:{_id:null,total:{$sum:1},met:{$sum:{$cond:[{$and:[{$ne:[{$ifNull:['$firstResponseAt',null]},null]},
          {$lte:['$firstResponseAt','$responseDeadline']}]},1,0]}}}}],
      deadlines:[{$match:{status:{$nin:['CLOSED','RESOLVED','CANCELLED']}}},
        {$project:{due:{$min:[{$cond:[{$ifNull:['$firstResponseAt',false]},null,'$responseDeadline']},'$resolutionDeadline']}}},
        {$match:{due:{$type:'date',$lte:new Date(+now+warningMs)}}},...group({$cond:[{$lte:['$due',now]},'late','soon']})]
    }}])
    const counts=Object.fromEntries(stats.statuses.map(v=>[v.name,v.value]))
    const total=stats.statuses.reduce((sum,item)=>sum+item.value,0)
    const deadlines=Object.fromEntries(stats.deadlines.map(v=>[v.name,v.value]))
    const response=stats.response[0]
    const result={total,counts,deadlines,statuses:stats.statuses,priorities:stats.priorities,
      categories:stats.categories,volume:stats.volume.reverse(),
      compliance:response?Math.round(1000*response.met/response.total)/10:null,
      averageHours:stats.resolution.length?Math.round(stats.resolution[0].average/360000)/10:null}
    if(admin){
      const departments=await Department.find().select('name description')
      const groups=await Ticket.aggregate([{$match:visibleTicket},{$group:{_id:'$departmentId',total:{$sum:1},
        unassigned:{$sum:{$cond:[{$and:[{$not:[{$ifNull:['$assignedAgentId',false]}]},
          {$not:[{$in:['$status',['RESOLVED','CLOSED','CANCELLED']]}]}]},1,0]}},
        progress:{$sum:{$cond:[{$eq:['$status','IN_PROGRESS']},1,0]}},
        resolved:{$sum:{$cond:[{$in:['$status',['RESOLVED','CLOSED']]},1,0]}},
        cancelled:{$sum:{$cond:[{$eq:['$status','CANCELLED']},1,0]}}}}])
      const [customers,agents,history]=await Promise.all([
        User.countDocuments({role:'CUSTOMER'}),
        User.find({role:'SUPPORT_AGENT'}).select('name departmentId availability isActive onLeave'),
        Ticket.aggregate([{$match:visibleTicket},{$unwind:'$assignments'},{$group:{
          _id:'$assignments.newDepartmentId',
          automatic:{$sum:{$cond:[{$eq:['$assignments.assignmentType','AUTOMATIC']},1,0]}},
          manual:{$sum:{$cond:[{$and:[{$eq:['$assignments.assignmentType','MANUAL']},
            {$ifNull:['$assignments.previousAgentId',false]}]},1,0]}}
        }}])
      ])
      result.departments=[...departments,{name:'No department',id:'null'}].map(d=>{
        const members=agents.filter(a=>String(a.departmentId??null)===d.id)
        const count=status=>members.filter(a=>a.isActive&&!a.onLeave&&a.availability===status).length
        const available=count('Available'),busy=count('Busy')
        const tickets=groups.find(row=>String(row._id)===d.id)
        const events=history.find(row=>String(row._id)===d.id)
        return {...tickets,departmentId:d.id,name:d.name,description:d.description,agents:members.length,available,busy,
          unavailable:members.length-available-busy,active:tickets?tickets.total-tickets.resolved-tickets.cancelled:0,
          automatic:events?.automatic??0,manual:events?.manual??0}
      })
      const load=new Map(stats.workload.map(a=>[String(a.name),a.value]))
      const pendingRegistrations=await User.countDocuments({role:'CUSTOMER',approvalStatus:'PENDING'})
      Object.assign(result,{customers,agents:agents.length,pendingRegistrations,workload:agents.map(a=>({name:a.name,value:load.get(a.id)||0}))})
    }else if(role==='CUSTOMER')result.company=(await Company.findById(companyId))?.companyName
    else {
      const agent=await User.findById(_id).populate('departmentId','name').select('departmentId')
      result.myDepartment=agent?.departmentId?.name
    }
    return result
  })
  const recentPromise=Ticket.find(where).sort({updatedAt:-1}).limit(6).select('ticketNumber subject priority status updatedAt history departmentId category issueType assignmentType assignedAt responseDeadline firstResponseAt resolutionDeadline projectId projectName projectComponentId')
    .populate('departmentId','name').populate({path:'projectId',select:'projectName components.name',
      ...(role==='CUSTOMER'?{match:customerProjectScope(req.user)}:{})})
  const [data,recent]=await Promise.all([dataPromise,recentPromise])
  const activity=recent.map(t=>({id:t.id,number:t.ticketNumber,action:t.history.at(-1)?.action,
    time:t.history.at(-1)?.timestamp})).sort((a,b)=>b.time-a.time)
  const alerts=await Notification.find({userId:_id,isRead:false,deletedAt:null,ticketId:{$in:recent.map(t=>t._id)}})
    .sort({timestamp:-1}).limit(4).select('title number ticketId')
  res.json({...data,activity,alerts,recent:recent.map(t=>({...t.toObject(),history:undefined}))})
})
export default router
