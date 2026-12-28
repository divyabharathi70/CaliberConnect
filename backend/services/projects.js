import {Project} from '../models/directory.js'
import {Ticket} from '../models/ticket.js'
import {scope} from './tickets.js'
import {normalizeStatus} from '../validators/project.js'

export function customerProjectScope(user){
  return {deletedAt:null,companyId:user.companyId,_id:{$in:user.selectedProjectIds??[]}}
}
export async function projectScope(user){
  if(user.role==='ADMIN')return {deletedAt:null}
  if(user.role==='CUSTOMER')return customerProjectScope(user)
  const ids=await Ticket.distinct('projectId',{...scope(user),$or:[
    {assignedAgentId:user._id},
    ...(user.departmentId?[{departmentId:user.departmentId}]:[]),
    {collaborators:{$elemMatch:{agentId:user._id,status:{$in:['INVITED','ACCEPTED','ACTIVE','COMPLETED']}}}}
  ],projectId:{$ne:null}})
  return {deletedAt:null,_id:{$in:ids}}
}
export function projectView(project,user){
  const data=project.toObject()
  delete data.pending
  data.projectKey??='PRJ-'+project.id.slice(-12).toUpperCase()
  data.status=normalizeStatus(data.status)
  if(user.role!=='CUSTOMER')return data
  const {projectName,projectKey,status,description,companyId,startDate,expectedEndDate,components,versions,updatedAt,
    shareTechnicalDetails}=data
  const shared=shareTechnicalDetails?{
    projectManager:data.projectManager,domain:data.domain,technologyStack:data.technologyStack,languages:data.languages,
    frontend:data.frontend,backend:data.backend,database:data.database,frameworks:data.frameworks
  }:{}
  return {_id:data._id,projectName,projectKey,status,description,companyId,startDate,expectedEndDate,updatedAt,
    shareTechnicalDetails,...shared,
    components:components.map(({_id,name,status,category})=>({_id,name,status,category})),
    versions:versions.filter(v=>v.status==='RELEASED').map(({_id,name,number,releaseDate})=>({_id,name,number,releaseDate}))}
}
export async function ticketCounts(user,ids){
  const rows=await Ticket.aggregate([
    {$match:{...scope(user),projectId:{$in:ids}}},
    {$group:{_id:'$projectId',total:{$sum:1},
      open:{$sum:{$cond:[{$in:['$status',['OPEN','ASSIGNED','REOPENED']]},1,0]}},
      progress:{$sum:{$cond:[{$in:['$status',['IN_PROGRESS','WAITING_FOR_CUSTOMER']]},1,0]}},
      resolved:{$sum:{$cond:[{$in:['$status',['RESOLVED','CLOSED']]},1,0]}}}}
  ])
  return new Map(rows.map(({_id,...counts})=>[String(_id),counts]))
}
export async function canViewProject(user,projectId){
  const where=await projectScope(user)
  return Boolean(await Project.exists({$and:[where,{_id:projectId}]}))
}
