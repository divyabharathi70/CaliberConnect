import {setTargets} from './sla.js'

import {check} from '../middleware/auth.js'
import {visibleTicket} from '../models/ticket.js'

export function scope(user){
  if(user.role==='ADMIN') return visibleTicket
  if(user.role==='CUSTOMER') return {...visibleTicket,customerId:user._id}
  const assigned={assignedAgentId:user._id}
  return user.departmentId?{...visibleTicket,$or:[assigned,{departmentId:user.departmentId}]}:{...visibleTicket,...assigned}
}

export function record(ticket,user,action,oldValue,newValue,reason){
  ticket.history.push({ticketId:ticket._id,performedBy:user.id,actor:user.name,action,
    oldValue,newValue,reason,version:ticket.isNew?0:ticket.version+1})
}

export async function apply(ticket,user,command,data){
  const admin=user.role==='ADMIN'
  const customer=user.role==='CUSTOMER'
  const assigned=user.role==='SUPPORT_AGENT' && user._id.equals(ticket.assignedAgentId)
  const current=ticket.status
  const requireAccess=ok=>check(ok,403,'Action not permitted')
  const requireState=ok=>check(ok,422,'Invalid ticket transition')
  const log=(action,before,after)=>record(ticket,user,action,before,after,data.reason)
  function transition(next){
    log('Status',current,next)
    ticket.status=next
  }
  if(command==='cancel'){
    requireAccess(customer && user._id.equals(ticket.customerId))
    requireState(['OPEN','ASSIGNED'].includes(current)&&!ticket.firstResponseAt)
    transition('CANCELLED')
  }else if(command==='escalate'){
    requireAccess(admin)
    requireState(!['CLOSED','RESOLVED','CANCELLED'].includes(current))
    log('Escalation',null,'Escalated')
  }else if(command==='edit'){
    requireAccess(customer && user._id.equals(ticket.customerId))
    requireState(current==='OPEN')
    for(const field of ['subject','description','issueType']){
      if(ticket[field]!==data[field]) log(field,ticket[field],data[field])
      ticket[field]=data[field]
    }
  }else if(command==='priority'){
    requireAccess(admin)
    requireState(!['RESOLVED','CLOSED','CANCELLED'].includes(current) && data.priority!==ticket.priority)
    log('Priority',ticket.priority,data.priority)
    ticket.priority=data.priority
    await setTargets(ticket)
  }else if(command==='resolve'){
    requireAccess(assigned)
    requireState(current==='IN_PROGRESS')
    const {rootCause,steps,summary}=data
    ticket.resolutionDetails={rootCause,steps,summary,resolvedAt:new Date()}
    transition('RESOLVED')
  }else if(command==='reopen'){
    requireAccess(admin || (customer && current!=='CLOSED'))
    requireState(['RESOLVED','CLOSED'].includes(current))
    transition('REOPENED')
  }else if(data.status==='CLOSED'){
    requireAccess(customer)
    requireState(current==='RESOLVED')
    transition('CLOSED')
  }else{
    requireAccess(assigned)
    const next={ASSIGNED:'IN_PROGRESS',REOPENED:'IN_PROGRESS',IN_PROGRESS:'WAITING_FOR_CUSTOMER',WAITING_FOR_CUSTOMER:'IN_PROGRESS'}
    requireState(next[current]===data.status)
    transition(data.status)
  }
}



