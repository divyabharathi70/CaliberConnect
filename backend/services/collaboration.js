import {Ticket,visibleTicket} from '../models/ticket.js'

export const acceptedCollaboration=['ACCEPTED','ACTIVE','COMPLETED']
export const liveCollaboration=['INVITED',...acceptedCollaboration]

export function isPrimary(ticket,user){return user.role==='SUPPORT_AGENT'&&ticket.assignedAgentId?.equals(user._id)}
export function hasCollaboration(ticket,user,statuses=liveCollaboration){
  return ticket.collaborators?.some(item=>item.agentId?.equals(user._id)&&statuses.includes(item.status))??false
}
export function canAccessCollaboration(ticket,user){
  return user.role==='ADMIN'||isPrimary(ticket,user)||hasCollaboration(ticket,user)
}
export function canDiscussInternally(ticket,user){
  return user.role==='ADMIN'||isPrimary(ticket,user)||hasCollaboration(ticket,user,acceptedCollaboration)
}
export function canManageCollaboration(ticket,user){return user.role==='ADMIN'||isPrimary(ticket,user)}

export async function findTicketAccess(user,ticketId,{includeDeleted=false}={}){
  const filter={_id:ticketId}
  if(user.role==='ADMIN'){
    if(!includeDeleted)filter.deletedAt=null
  }else if(user.role==='CUSTOMER')Object.assign(filter,{deletedAt:null,customerId:user._id})
  else{
    filter.deletedAt=null
    filter.$or=[{assignedAgentId:user._id},{collaborators:{$elemMatch:{agentId:user._id,status:{$in:liveCollaboration}}}}]
    if(user.departmentId)filter.$or.push({departmentId:user.departmentId})
  }
  return Ticket.findOne(filter)
}

export function logCollaboration(ticket,user,action,details=''){
  ticket.collaborationActivity.push({actorId:user._id,actorName:user.name,action,details,timestamp:new Date()})
}
