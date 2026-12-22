import {outbox} from './notification.js'
import {Schema,model} from 'mongoose'
const ticketId={type:Schema.Types.ObjectId,ref:'Ticket',required:true}
const user={type:Schema.Types.ObjectId,ref:'User',required:true}
const visibility={type:String,enum:['PUBLIC','INTERNAL'],required:true}

export const Attachment=model('Attachment',new Schema({
  ticketId:{...ticketId,required(){return !this.projectId&&!this.feedbackId}},projectId:{type:Schema.Types.ObjectId,ref:'Project'},
  feedbackId:{type:Schema.Types.ObjectId,ref:'CustomerFeedback'},
  collaborationNoteId:{type:Schema.Types.ObjectId,ref:'InvestigationNote'},
  uploadedBy:user,originalName:String,storedName:String,mimeType:String,size:Number,
  visibility,content:{type:Buffer,select:false,required(){return !this.removedAt}},removedAt:Date,removedBy:{...user,required:false}
},{timestamps:true}))

const comment=new Schema({
  ticketId,senderId:user,senderName:String,role:String,visibility,
  message:{type:String,required:true,maxlength:4000},
  attachments:[{type:Schema.Types.ObjectId,ref:'Attachment'}]
},{timestamps:true})
comment.index({ticketId:1,visibility:1,_id:-1})
comment.plugin(outbox)
export const Comment=model('Comment',comment)
export const Feedback=model('Feedback',new Schema({
  ticketId:{...ticketId,unique:true},customerId:user,rating:{type:Number,min:1,max:5},comment:String
},{timestamps:true}))

const feedbackMessage=new Schema({senderId:user,senderName:String,senderRole:{type:String,enum:['CUSTOMER','ADMIN'],required:true},
  message:{type:String,required:true,maxlength:4000},attachments:[{type:Schema.Types.ObjectId,ref:'Attachment'}]}, {timestamps:true})
const customerFeedback=new Schema({
  customerId:user,companyId:{type:Schema.Types.ObjectId,ref:'Company'},subject:{type:String,required:true,maxlength:160},
  category:{type:String,enum:['Technical Support','Product Experience','Service Quality','Knowledge Base','Feature Request','General Feedback'],required:true},
  description:{type:String,required:true,maxlength:4000},rating:{type:Number,min:1,max:5,required:true},
  ticketId:{type:Schema.Types.ObjectId,ref:'Ticket'},attachments:[{type:Schema.Types.ObjectId,ref:'Attachment'}],
  status:{type:String,enum:['NEW','IN_REVIEW','REPLIED','RESOLVED'],default:'NEW'},messages:[feedbackMessage],
  resolvedAt:Date,lastRepliedBy:{type:Schema.Types.ObjectId,ref:'User'},lastRepliedAt:Date
},{timestamps:true})
customerFeedback.index({customerId:1,createdAt:-1})
customerFeedback.index({status:1,createdAt:-1})
export const CustomerFeedback=model('CustomerFeedback',customerFeedback)

