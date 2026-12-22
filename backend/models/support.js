import {model,Schema} from 'mongoose'
const ref=name=>({type:Schema.Types.ObjectId,ref:name})
export const Policy=model('Policy',new Schema({
  priority:{type:String,unique:true},response:Number,resolution:Number
},{timestamps:true}))
const article=new Schema({
  title:String,content:String,commonSymptoms:String,possibleRootCauses:String,
  category:String,keywords:[String],published:Boolean,
  link:String,createdBy:ref('User'),deletedAt:Date,deletedBy:ref('User')
},{timestamps:true})
article.index({published:1,category:1,updatedAt:-1})
export const KnowledgeArticle=model('KnowledgeArticle',article)
const incident=new Schema({
  title:String,tickets:[ref('Ticket')],createdBy:ref('User'),resolvedAt:Date,deletedAt:Date,deletedBy:ref('User'),
  updates:[{author:String,message:String,timestamp:{type:Date,default:Date.now}}]
},{timestamps:true,optimisticConcurrency:true})
incident.index({tickets:1,updatedAt:-1})
export const Incident=model('Incident',incident)
