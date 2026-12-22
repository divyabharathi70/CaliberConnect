import mongoose from 'mongoose'
import {outbox} from './notification.js'
const {Schema,model}=mongoose

const department=new Schema({
  name:{type:String,required:true,unique:true},
  description:String,
  categories:[String],issueTypes:[String],isActive:{type:Boolean,default:true}
},{timestamps:true,toJSON:{virtuals:true}})
// Membership is stored once on the agent, so transfers cannot leave stale lists.
department.virtual('agents',{ref:'User',localField:'_id',foreignField:'departmentId',match:{role:'SUPPORT_AGENT'}})
department.virtual('ticketCount',{ref:'Ticket',localField:'_id',foreignField:'departmentId',count:true,match:{deletedAt:null}})
export const Department=model('Department',department)

const objectId=Schema.Types.ObjectId
export const projectStatuses=['PLANNING','ACTIVE','ON_HOLD','COMPLETED','ARCHIVED']
export const legacyProjectStatuses={'Active':'ACTIVE','On hold':'ON_HOLD','Completed':'COMPLETED'}
const component=new Schema({
  name:String,description:String,category:String,departmentId:{type:objectId,ref:'Department'},
  leadId:{type:objectId,ref:'User'},status:String
})
const version=new Schema({name:String,number:String,releaseDate:Date,status:String,releaseNotes:String,description:String})
const project=new Schema({
  projectName:{type:String,required:true},
  projectKey:String,description:String,detailedDescription:String,projectType:String,owner:String,projectManager:String,
  companyId:{type:objectId,ref:'Company',required(){return this.isNew}},createdBy:{type:objectId,ref:'User'},
  shareTechnicalDetails:{type:Boolean,default:false},deletedAt:Date,deletedBy:{type:objectId,ref:'User'},
  status:{type:String,enum:[...projectStatuses,...Object.keys(legacyProjectStatuses)],required:true},
  startDate:Date,expectedEndDate:Date,
  domain:String,technologyStack:[String],languages:[String],frontend:[String],backend:[String],
  database:[String],frameworks:[String],infrastructure:String,deployment:String,
  repositoryUrl:String,apiDocumentationUrl:String,technicalDocumentationUrl:String,
  objectives:String,scope:String,technicalNotes:String,dependencies:String,limitations:String,additionalInformation:String,
  departmentIds:[{type:objectId,ref:'Department'}],components:[component],versions:[version],
  attachments:[{type:objectId,ref:'Attachment'}],
  activity:[{action:String,actor:String,timestamp:{type:Date,default:Date.now}}]
},{timestamps:true,optimisticConcurrency:true,versionKey:'version'})
project.index({companyId:1,projectName:1},{unique:true})
project.index({projectKey:1},{unique:true,sparse:true})
project.index({companyId:1,status:1,updatedAt:-1})
project.plugin(outbox)
export const Project=model('Project',project)
