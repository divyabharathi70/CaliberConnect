import {Schema,model} from 'mongoose'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'

export const titles={
  autoAssigned:'Ticket automatically assigned',missingRoute:'Unassigned · Configure department mapping',
  noAgent:'Unassigned · No eligible agent',create:'Ticket created',assign:'Ticket assigned',reassign:'Ticket reassigned',
  edit:'Ticket updated',priority:'Priority changed',status:'Status changed',
  resolve:'Ticket resolved',reopen:'Ticket reopened',escalate:'Ticket escalated',cancel:'Ticket cancelled',
  responseSoon:'First response due soon',responseLate:'First response overdue',
  resolutionSoon:'Resolution due soon',resolutionLate:'Resolution overdue',reply:'New reply'
}
const id=z.string().regex(/^[a-f0-9]{24}$/)
const replyPreviewLimit=180
const ticketJob=z.strictObject({
  eventId:z.uuid(),ticketId:id,actorId:id,agentId:id.optional(),
  type:z.enum(Object.keys(titles)),timestamp:z.iso.datetime(),
  replyPreview:z.string().min(1).max(replyPreviewLimit).optional()
})
const projectJobSchema=z.strictObject({
  eventId:z.uuid(),projectId:id,actorId:id,type:z.enum(['projectCreated','projectUpdated']),timestamp:z.iso.datetime()
})
const collaborationJobSchema=z.strictObject({
  eventId:z.uuid(),ticketId:id,actorId:id,recipientId:id,
  type:z.enum(['collaborationInvited','collaborationAccepted','collaborationDeclined','collaborationRemoved','collaborationCompleted','collaborationAllCompleted']),
  timestamp:z.iso.datetime(),reason:z.string().max(500).optional()
})
export const jobSchema=z.union([ticketJob,projectJobSchema,collaborationJobSchema])
export function projectJob(project,actor,type){
  return projectJobSchema.parse({eventId:randomUUID(),projectId:project.id,actorId:actor.id,type,timestamp:new Date().toISOString()})
}
export function job(ticket,actor,type,reply){
  const text=type==='reply'?reply?.replace(/\s+/g,' ').trim():undefined
  const replyPreview=text&&text.length>replyPreviewLimit
    ?text.slice(0,replyPreviewLimit-1).replace(/[\uD800-\uDBFF]$/,'').trimEnd()+'…'
    :text
  return jobSchema.parse({eventId:randomUUID(),ticketId:ticket.id,actorId:actor.id,
    agentId:ticket.assignedAgentId?.toString(),type,timestamp:new Date().toISOString(),
    ...(replyPreview?{replyPreview}:{})})
}
export function collaborationJob(ticket,actor,recipientId,type,reason){
  return collaborationJobSchema.parse({eventId:randomUUID(),ticketId:ticket.id,actorId:actor.id,recipientId:String(recipientId),type,
    timestamp:new Date().toISOString(),...(reason?{reason}:{})})
}

// Persist alongside the business write, including on standalone MongoDB.
export function outbox(schema){
  schema.add({pending:{type:[Schema.Types.Mixed],default:undefined}})
  schema.index({'pending.eventId':1},{sparse:true})
}
const schema=new Schema({
  eventId:{type:String,required:true},userId:{type:Schema.Types.ObjectId,ref:'User',required:true},
  ticketId:{type:Schema.Types.ObjectId,ref:'Ticket',required(){return !this.projectId&&!this.feedbackId}},
  projectId:{type:Schema.Types.ObjectId,ref:'Project'},
  feedbackId:{type:Schema.Types.ObjectId,ref:'CustomerFeedback'},
  number:String,title:String,message:String,type:String,replyPreview:String,
  isRead:{type:Boolean,default:false},timestamp:Date,emailSentAt:Date,deletedAt:Date
})
schema.index({eventId:1,userId:1},{unique:true})
schema.index({userId:1,isRead:1,timestamp:-1})
schema.index({userId:1,isRead:1,deletedAt:1,timestamp:-1})
export const Notification=model('Notification',schema)

