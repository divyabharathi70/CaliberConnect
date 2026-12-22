import {outbox} from './notification.js'
import {Schema,model} from 'mongoose'
import {statuses,priorities} from '../validators/ticket.js'
const ref=name=>({type:Schema.Types.ObjectId,ref:name})
const event={ticketId:Schema.Types.ObjectId,timestamp:{type:Date,default:Date.now},reason:String}
const history=new Schema({...event,action:String,oldValue:String,newValue:String,
  performedBy:ref('User'),actor:String,version:Number})
const assignment=new Schema({...event,previousDepartmentId:ref('Department'),newDepartmentId:ref('Department'),
  assignmentType:String,override:Boolean,previousAgentId:ref('User'),newAgentId:ref('User'),assignedBy:ref('User')})
const collaborator=new Schema({agentId:{...ref('User'),required:true},status:{type:String,enum:['INVITED','ACCEPTED','DECLINED','ACTIVE','COMPLETED','REMOVED'],required:true},
  invitedBy:ref('User'),reason:String,invitedAt:{type:Date,default:Date.now},respondedAt:Date,joinedAt:Date,completedAt:Date,removedAt:Date})
const collaborationEvent=new Schema({actorId:ref('User'),actorName:String,action:String,details:String,timestamp:{type:Date,default:Date.now}})
export const TicketHistory=model('TicketHistory',history)
export const Assignment=model('Assignment',assignment)
// Embed the audit trail so one version-checked write commits the entire change.
const schema=new Schema({
  ticketNumber:{type:String,required:true,unique:true},
  subject:String,description:String,issueType:String,
  companyId:ref('Company'),customerId:ref('User'),projectId:ref('Project'),projectName:String,
  projectComponentId:Schema.Types.ObjectId,projectVersionId:Schema.Types.ObjectId,
  departmentId:ref('Department'),assignedAgentId:ref('User'),
  category:String,assignmentType:String,assignedAt:Date,status:{type:String,enum:statuses,default:'OPEN'},
  priority:{type:String,enum:priorities},responseDeadline:Date,firstResponseAt:Date,resolutionDeadline:Date,slaEvents:[String],
  deletedAt:Date,deletedBy:ref('User'),
  resolutionDetails:{rootCause:String,steps:String,summary:String,resolvedAt:Date},
  attachments:[ref('Attachment')],history:[history],assignments:[assignment],
  collaborators:[collaborator],collaborationActivity:[collaborationEvent]
},{timestamps:true,versionKey:'version',optimisticConcurrency:true})
for(const field of ['companyId','customerId','assignedAgentId','departmentId','status']) schema.index({[field]:1,updatedAt:-1})
schema.index({responseDeadline:1,status:1})
schema.index({'assignments.newAgentId':1})
schema.index({projectId:1,projectComponentId:1,createdAt:-1})
schema.index({deletedAt:1,updatedAt:-1})
schema.index({customerId:1,deletedAt:1,updatedAt:-1})
schema.index({resolutionDeadline:1,status:1})
schema.index({'collaborators.agentId':1,'collaborators.status':1,deletedAt:1})
schema.plugin(outbox)
export const Ticket=model('Ticket',schema)
export const visibleTicket={deletedAt:null}



