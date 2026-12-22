import {Department,Project} from '../models/directory.js'
import {User} from '../models/accounts.js'
import {Ticket,visibleTicket} from '../models/ticket.js'
import {check} from '../middleware/auth.js'
import {record} from './tickets.js'

// The API owns one socket registry. Serialize capacity decisions through the
// version-checked save in that same process, including membership changes.
let tail=Promise.resolve()
export function serialized(handler){
  return (req,res)=>{
    const run=tail.then(()=>handler(req,res))
    tail=run.catch(()=>{})
    return run
  }
}
export const activeDepartment={isActive:{$ne:false}}
const system={id:'000000000000000000000000',name:'Automatic routing'}

export async function candidates(departmentId){
  const departments=await Department.find(activeDepartment).select('name').sort({name:1})
  const ids=departments.map(d=>d.id)
  const roster=await User.find({role:'SUPPORT_AGENT',isActive:true,
    departmentId:{$in:departmentId?ids.filter(id=>id===departmentId):ids}})
    .select('name departmentId skills workloadLimit availability onLeave')
  const counts=await workloads(roster,true)
  const agents=roster.map(a=>{
    const load=counts.get(a.id)
    const status=a.onLeave?'On leave':a.availability
    const workload=load?.count||0
    return {_id:a.id,name:a.name,department:String(a.departmentId),skills:a.skills,
      workload,limit:a.workloadLimit,status,last:load?.last||0,
      eligible:status==='Available'&&workload<a.workloadLimit}
  }).sort((a,b)=>a.workload-b.workload||a.last-b.last||a._id.localeCompare(b._id))
  return {departments,agents}
}

export const activeStatus={$in:['ASSIGNED','IN_PROGRESS','WAITING_FOR_CUSTOMER','REOPENED']}
export async function workloads(roster,includeLast=false){
  const ids=roster.map(a=>a._id)
  const loads=await Ticket.aggregate([
    {$match:{...visibleTicket,assignedAgentId:{$in:ids}}},
    {$group:{_id:'$assignedAgentId',total:{$sum:1},last:{$max:'$assignedAt'},
      count:{$sum:{$cond:[{$in:['$status',activeStatus.$in]},1,0]}}}}
  ])
  const counts=new Map(loads.map(l=>[String(l._id),l]))
  // Transfers affect the tie-break timestamp only, never the current count.
  if(includeLast&&ids.length){
    const history=await Ticket.aggregate([
      {$match:{'assignments.newAgentId':{$in:ids}}},
      {$project:{assignments:1}},
      {$unwind:'$assignments'},
      {$match:{'assignments.newAgentId':{$in:ids}}},
      {$group:{_id:'$assignments.newAgentId',last:{$max:'$assignments.timestamp'}}}
    ])
    for(const row of history){
      const key=String(row._id)
      const load=counts.get(key)??{count:0,total:0}
      if(row.last>(load.last||0))load.last=row.last
      counts.set(key,load)
    }
  }
  return counts
}

async function assign(ticket,agent,department,user,reason,override=false){
  const previous=ticket.assignedAgentId
  const oldAgent=previous?await User.findById(previous).select('name'):null
  const oldDept=ticket.departmentId?await Department.findById(ticket.departmentId).select('name'):null
  const assignmentType=user===system?'AUTOMATIC':'MANUAL'
  const timestamp=new Date()
  ticket.assignments.push({ticketId:ticket.id,assignedBy:user.id,assignmentType,reason,timestamp,override,
    previousDepartmentId:ticket.departmentId,newDepartmentId:department.id,previousAgentId:previous,newAgentId:agent._id})
  record(ticket,user,override?'Manual override':previous?'Reassigned':user===system?'Automatically assigned':'Assigned',
    (oldDept?.name||'No department')+' / '+(oldAgent?.name||'Unassigned'),department.name+' / '+agent.name,reason)
  Object.assign(ticket,{departmentId:department.id,assignedAgentId:agent._id,assignedAt:timestamp,assignmentType})
  if(!previous){
    record(ticket,user,'Status','OPEN','ASSIGNED')
    ticket.status='ASSIGNED'
  }
}

export async function route(ticket){
  const matches=await Department.find({...activeDepartment,categories:ticket.category,issueTypes:ticket.issueType}).limit(2)
  const mapping=matches.length===1?matches[0]:null
  const project=ticket.projectId&&ticket.projectComponentId
    ?await Project.findById(ticket.projectId).select('components'):null
  const component=project?.components.id(ticket.projectComponentId)
  const explicit=component?.departmentId?await Department.findOne({_id:component.departmentId,...activeDepartment}):null
  const department=explicit??mapping
  if(explicit)record(ticket,system,'Routing',mapping?.name,explicit.name,'Project component routing takes precedence for '+component.name)
  const old=ticket.departmentId
  if(!department){
    ticket.departmentId=undefined
    record(ticket,system,'Routing',old?.toString(),'Awaiting department configuration')
    return 'missingRoute'
  }
  const {agents}=await candidates(department.id)
  const agent=agents.find(a=>a.eligible)
  if(!agent){
    record(ticket,system,'Routing',old?.toString(),department.name+' / Unassigned')
    ticket.departmentId=department.id
    return 'noAgent'
  }
  await assign(ticket,agent,department,system,"Lowest active workload among available agents below capacity")
  return 'autoAssigned'
}

export async function manual(ticket,user,command,data){
  check(user.role==='ADMIN',403,'Action not permitted')
  const first=command==='assign'
  check(first?ticket.status==='OPEN'&&!ticket.assignedAgentId:
    ticket.assignedAgentId&&!['RESOLVED','CLOSED','CANCELLED'].includes(ticket.status),422,'Invalid ticket transition')
  const {agents,departments}=await candidates()
  const agent=agents.find(a=>a._id===data.agentId&&a.eligible)
  check(agent&&!ticket.assignedAgentId?.equals(agent._id),422,'Choose a different available agent below capacity')
  const target=data.departmentId||ticket.departmentId?.toString()||agent.department
  const department=departments.find(d=>d.id===target)
  check(department,422,'Select an active department')
  const cross=target!==agent.department
  check(!cross||data.override===true,422,'Explicit cross-department override required')
  check(!(cross||data.override||ticket.departmentId&&!ticket.departmentId.equals(target))||data.reason,422,'Provide a reason for this transfer')
  await assign(ticket,agent,department,user,data.reason,cross)
}
