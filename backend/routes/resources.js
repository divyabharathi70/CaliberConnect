import {Router} from 'express'
import {z} from 'zod'
import {Incident,KnowledgeArticle} from '../models/support.js'
import {Department} from '../models/directory.js'
import {User} from '../models/accounts.js'
import {Ticket} from '../models/ticket.js'
import {authorize,check} from '../middleware/auth.js'
import {scope} from '../services/tickets.js'
import {categories} from '../validators/ticket.js'
import {id} from '../validators/directory.js'

const title=z.string().trim().min(3).max(160)
const page=z.coerce.number().int().min(1).max(100000).default(1)
const search=z.string().trim().max(100).optional()
const category=z.enum(categories)
const article=z.strictObject({title,content:z.string().trim().min(1).max(9000),category,
  commonSymptoms:z.string().trim().max(4000).optional(),
  possibleRootCauses:z.string().trim().max(4000).optional(),
  keywords:z.array(z.string().trim().min(1).max(60)).max(25).optional(),published:z.boolean(),
  link:z.union([z.literal(''),z.url({protocol:/^https?$/}).max(500)])})
const empty=z.strictObject({})
function literal(s){return new RegExp(s.replace(/[^a-z0-9 ]/gi,c=>'\\'+c),'i')}
export const knowledge=Router()
function visible(user){
  if(user.role==='ADMIN')return {deletedAt:null}
  if(user.role==='SUPPORT_AGENT')return {deletedAt:null,$or:[{published:true},{createdBy:user.id}]}
  return {deletedAt:null,published:true}
}
function author(req,res,next){
  check(['ADMIN','SUPPORT_AGENT'].includes(req.user.role),403,'Staff only')
  next()
}
knowledge.get('/',async(req,res)=>{
  const q=z.strictObject({page,search,category:category.optional(),deleted:z.literal('true').optional(),
    department:z.union([id,z.literal('general')]).optional()}).parse(req.query)
  const where=visible(req.user)
  if(q.deleted){
    check(req.user.role==='ADMIN',403,'Deleted articles are admin only')
    where.deletedAt={$ne:null}
  }
  const departmentsPromise=Department.find().select('name').sort({name:1}).lean()
  if(q.department){
    const departments=await departmentsPromise
    const departmentIds=q.department==='general'?departments.map(d=>d._id):[q.department]
    const authors=await User.distinct('_id',{role:'SUPPORT_AGENT',departmentId:{$in:departmentIds}})
    where.createdBy=q.department==='general'?{$nin:authors}:{$in:authors}
  }
  if(q.category)where.category=q.category
  if(q.search)where.$and=[{$or:['title','content','commonSymptoms','possibleRootCauses','keywords'].map(key=>({[key]:literal(q.search)}))}]
  const [departments,items,total]=await Promise.all([
    departmentsPromise,
    KnowledgeArticle.find(where).sort({updatedAt:-1,_id:1}).skip((q.page-1)*10).limit(10)
      .populate('createdBy','departmentId role').lean(),
    KnowledgeArticle.countDocuments(where)])
  const byId=new Map(departments.map(department=>[String(department._id),department]))
  const results=items.map(({createdBy,...item})=>({...item,createdBy:createdBy?._id,
    department:createdBy?.role==='SUPPORT_AGENT'?byId.get(String(createdBy.departmentId)):undefined}))
  res.json({items:results,total,categories,departments})
})
knowledge.get('/:id',async(req,res)=>{
  empty.parse(req.query)
  const item=await KnowledgeArticle.findOne({...visible(req.user),_id:id.parse(req.params.id)})
  check(item,404,'Article not found')
  res.json(item)
})
knowledge.post('/',author,async(req,res)=>{
  empty.parse(req.query)
  const data=article.parse(req.body)
  res.status(201).json(await KnowledgeArticle.create({...data,createdBy:req.user.id}))
})
knowledge.put('/:id',author,async(req,res)=>{
  empty.parse(req.query)
  const data=article.parse(req.body)
  const where=req.user.role==='ADMIN'?{deletedAt:null}:{deletedAt:null,createdBy:req.user.id}
  const item=await KnowledgeArticle.findOneAndUpdate({...where,_id:id.parse(req.params.id)},data,{returnDocument:'after'})
  check(item,404,'Article not found')
  res.json(item)
})
knowledge.delete('/:id',authorize('ADMIN'),async(req,res)=>{
  empty.parse(req.query)
  const result=await KnowledgeArticle.updateOne({_id:id.parse(req.params.id),deletedAt:null},
    {$set:{deletedAt:new Date(),deletedBy:req.user._id}})
  check(result.modifiedCount,404,'Article not found')
  res.status(204).end()
})
knowledge.patch('/:id/restore',authorize('ADMIN'),async(req,res)=>{
  empty.parse(req.query)
  const result=await KnowledgeArticle.updateOne({_id:id.parse(req.params.id),deletedAt:{$ne:null}},
    {$unset:{deletedAt:1,deletedBy:1}})
  check(result.modifiedCount,404,'Deleted article not found')
  res.status(204).end()
})

export const incidents=Router()
incidents.use((req,res,next)=>{check(req.user.role!=='CUSTOMER',403,'Staff only');next()})
async function allowed(user,ids){
  check(await Ticket.countDocuments({...scope(user),_id:{$in:ids}})===ids.length,404,'Ticket not found or unavailable')
}
const refs=z.array(id).min(1).max(50).refine(ids=>new Set(ids).size===ids.length,'Remove duplicate tickets')
incidents.get('/',async(req,res)=>{
  const q=z.strictObject({page,search,deleted:z.literal('true').optional()}).parse(req.query)
  const where={deletedAt:null}
  if(q.deleted){
    check(req.user.role==='ADMIN',403,'Deleted incidents are admin only')
    where.deletedAt={$ne:null}
  }
  if(q.search)where.title=literal(q.search)
  if(req.user.role!=='ADMIN'){
    const accessible=await Ticket.distinct('_id',scope(req.user))
    where.tickets={$not:{$elemMatch:{$nin:accessible}}}
  }
  const [items,total]=await Promise.all([
    Incident.find(where).sort({updatedAt:-1,_id:1}).skip((q.page-1)*10).limit(10)
      .populate('tickets','ticketNumber subject category status'),
    Incident.countDocuments(where)])
  res.json({items,total})
})
incidents.post('/',async(req,res)=>{
  empty.parse(req.query)
  const data=z.strictObject({title,tickets:refs}).parse(req.body)
  await allowed(req.user,data.tickets)
  res.status(201).json(await Incident.create({...data,createdBy:req.user.id}))
})
incidents.patch('/:id',async(req,res)=>{
  empty.parse(req.query)
  const data=z.strictObject({tickets:refs.optional(),message:z.string().trim().min(1).max(2000).optional(),
    resolve:z.boolean().optional(),version:z.number().int().nonnegative()}).parse(req.body)
  const item=await Incident.findOne({_id:id.parse(req.params.id),deletedAt:null})
  check(item,404,'Incident not found')
  await allowed(req.user,item.tickets)
  check(!item.resolvedAt,422,'This incident is resolved')
  check(data.version===item.__v,409,'Incident changed. Refresh and retry.')
  check(data.message||data.tickets,400,'Enter an update or link a ticket')
  if(data.tickets){
    await allowed(req.user,data.tickets)
    check(data.tickets.length+item.tickets.length<=50,400,'Maximum 50 tickets per incident')
    item.tickets.addToSet(...data.tickets)
  }
  if(data.resolve){
    check(data.message,400,'Enter the incident resolution')
    item.resolvedAt=new Date()
  }
  if(data.message)item.updates.push({author:req.user.name,message:data.message})
  try{await item.save()}catch(error){check(error.name!=='VersionError',409,'Incident changed. Refresh and retry.');throw error}
  res.json(item)
})
incidents.delete('/:id',authorize('ADMIN'),async(req,res)=>{
  empty.parse(req.query)
  const result=await Incident.updateOne({_id:id.parse(req.params.id),deletedAt:null},
    {$set:{deletedAt:new Date(),deletedBy:req.user._id},$inc:{__v:1}})
  check(result.modifiedCount,404,'Incident not found')
  res.status(204).end()
})
incidents.patch('/:id/restore',authorize('ADMIN'),async(req,res)=>{
  empty.parse(req.query)
  const result=await Incident.updateOne({_id:id.parse(req.params.id),deletedAt:{$ne:null}},
    {$unset:{deletedAt:1,deletedBy:1},$inc:{__v:1}})
  check(result.modifiedCount,404,'Deleted incident not found')
  res.status(204).end()
})
