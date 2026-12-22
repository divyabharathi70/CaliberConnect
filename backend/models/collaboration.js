import {Schema,model} from 'mongoose'

const history=new Schema({editorId:{type:Schema.Types.ObjectId,ref:'User',required:true},editorName:String,
  editedAt:{type:Date,default:Date.now},technicalFindings:String,investigationSteps:String,identifiedCause:String,suggestedNextAction:String})

const note=new Schema({
  ticketId:{type:Schema.Types.ObjectId,ref:'Ticket',required:true,index:true},
  authorId:{type:Schema.Types.ObjectId,ref:'User',required:true},
  technicalFindings:{type:String,required:true,maxlength:4000},
  investigationSteps:{type:String,required:true,maxlength:4000},
  identifiedCause:{type:String,default:'',maxlength:2000},
  suggestedNextAction:{type:String,default:'',maxlength:2000},
  attachments:[{type:Schema.Types.ObjectId,ref:'Attachment'}],
  history:[history],deletedAt:Date,deletedBy:{type:Schema.Types.ObjectId,ref:'User'}
},{timestamps:true})
note.index({ticketId:1,createdAt:-1})

export const InvestigationNote=model('InvestigationNote',note)
