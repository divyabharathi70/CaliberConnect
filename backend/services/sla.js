import {Ticket,visibleTicket} from '../models/ticket.js'
import {Policy} from '../models/support.js'
import {job} from '../models/notification.js'

export const defaults={Critical:15,High:60,Medium:240,Low:480}
export async function setTargets(ticket){
  const config=await Policy.findOne({priority:ticket.priority})
  const start=Number(ticket.createdAt??Date.now())
  if(!ticket.firstResponseAt)ticket.responseDeadline=new Date(start+(config?.response??defaults[ticket.priority])*60000)
  ticket.resolutionDeadline=config?.resolution?new Date(start+config.resolution*60000):undefined
}

export const active={...visibleTicket,status:{$nin:['RESOLVED','CLOSED','CANCELLED']}}
export const warningMs=10*60000
export function targets(ticket){
  return [
    !ticket.firstResponseAt && ticket.responseDeadline && {kind:'response',due:ticket.responseDeadline},
    ticket.resolutionDeadline && {kind:'resolution',due:ticket.resolutionDeadline}
  ].filter(Boolean)
}
const system={id:'000000000000000000000000'}
export async function scan(app,now=Date.now()){
  const limit=new Date(now+warningMs)
  const query={...active,$or:[
    {firstResponseAt:null,responseDeadline:{$lte:limit}},
    {resolutionDeadline:{$lte:limit}}
  ]}
  for await(const ticket of Ticket.find(query).select('version responseDeadline resolutionDeadline firstResponseAt assignedAgentId slaEvents').cursor()){
    for(const {kind,due} of targets(ticket)){
      if(due>limit)continue
      const late=+due<=now
      const marker=kind+'-'+Number(due)+(late?'-late':'-soon')
      if(ticket.slaEvents.includes(marker))continue
      const event=job(ticket,system,kind+(late?'Late':'Soon'))
      const action=late?'Escalation':'SLA warning'
      const update=await Ticket.updateOne({_id:ticket._id,...active,version:ticket.version,
        ...(kind==='response'?{firstResponseAt:null}:{}),slaEvents:{$ne:marker}},
        {$push:{slaEvents:marker,pending:event,history:{ticketId:ticket.id,actor:'SLA monitor',
          action,newValue:event.type==='responseLate'?'First response overdue':kind+' '+(late?'overdue':'due soon'),
          timestamp:new Date(now),version:ticket.version+1}},$inc:{version:1}})
      if(update.modifiedCount){
        ticket.version++
        app.locals.store?.invalidate('dashboard')
        app.locals.live?.publish(ticket,late?['ticket:escalated','ticket:updated']:['ticket:updated'],system.id)
      }
    }
  }
}
export function startMonitor(app){
  let stopped=false,timer,running
  function run(){
    running=scan(app).catch(e=>console.error('SLA check failed',e.name)).finally(()=>{
      if(!stopped)timer=setTimeout(run,30000)
    })
  }
  run()
  return async()=>{stopped=true;clearTimeout(timer);await running}
}

