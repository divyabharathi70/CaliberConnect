import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'

test('Deletion, recovery, cancellation and dependency protection',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  process.env.SMTP_URL=''
  const {connect}=await import('../config/db.js')
  const {issue}=await import('../middleware/auth.js')
  const {User,Company}=await import('../models/accounts.js')
  const {Department,Project}=await import('../models/directory.js')
  const {Ticket}=await import('../models/ticket.js')
  const {KnowledgeArticle,Incident}=await import('../models/support.js')
  const {Attachment,Comment}=await import('../models/conversation.js')
  const {Notification,job}=await import('../models/notification.js')
  const {processor}=await import('../workers/notifications.js')
  const app=(await import('../app.js')).default
  const cached=new Map()
  const events=[]
  app.locals.store={invalidate(){cached.clear()},async cached(group,key,ttl,load){
    if(cached.has(key))return {source:'HIT',data:cached.get(key)}
    const data=await load()
    cached.set(key,data)
    return {source:'MISS',data}
  }}
  app.locals.live={publish(ticket,names,actor,internal,previous){events.push({ticketId:ticket.id,names,previous})},
    read(){},notify(){},revoke(){},directoryChanged(){}}
  t.after(async()=>{
    if(mongoose.connection.name===db)await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await connect()
  const company=await Company.create({key:'company',companyName:'Company',isActive:true})
  const other=await Company.create({key:'empty',companyName:'Empty Company',isActive:true})
  const make=(name,role,props={})=>User.create({name,role,isActive:true,email:name+'@example.com',password:randomUUID(),...props})
  const admin=await make('admin','ADMIN')
  const buyer=await make('buyer','CUSTOMER',{companyId:company.id})
  const peer=await make('peer','CUSTOMER',{companyId:company.id})
  const agent=await make('agent','SUPPORT_AGENT',{availability:'Busy'})
  const inactive=await make('unused','CUSTOMER',{companyId:company.id,isActive:false})
  const inactiveAgent=await make('unusedagent','SUPPORT_AGENT',{isActive:false})
  const dept=await Department.create({name:'Support',categories:['Other Technical Support'],issueTypes:['Setup']})
  const empty=await Department.create({name:'Unused'})
  const call=(user,path,method='get')=>request(app)[method]('/api/'+path).set('Authorization','Bearer '+issue(user))
  const issueData={subject:'Request',description:'Please help with setup',category:'Other Technical Support',issueType:'Setup',priority:'High'}
  const ticket=(await call(buyer,'tickets','post').send(issueData).expect(201)).body
  const path='tickets/'+ticket._id

  await t.test('Directory deletion checks roles, memberships and historical records',async()=>{
    await call(buyer,'companies/'+other.id,'delete').expect(403)
    await call(agent,'customers/'+inactive.id,'delete').expect(403)
    await call(admin,'companies/'+company.id,'delete').expect(409)
    await call(admin,'companies/'+other.id,'delete').expect(204)
    await call(admin,'customers/'+inactive.id,'delete').expect(204)
    await call(admin,'agents/'+inactiveAgent.id,'delete').expect(204)
    await call(admin,'customers/'+buyer.id,'delete').expect(409)
    await call(admin,'departments/'+dept.id,'delete').expect(409)
    await call(admin,'departments/'+empty.id,'delete').expect(204)
    await Ticket.updateOne({_id:ticket._id},{$set:{assignedAgentId:agent.id,status:'ASSIGNED'}})
    const blocked=await call(admin,'agents/'+agent.id,'delete').expect(409)
    assert.match(blocked.body.message,/Reassign/)
    await Ticket.updateOne({_id:ticket._id},{$unset:{assignedAgentId:1},$set:{status:'OPEN'}})
  })

  await t.test('Project and document deletion preserve history and shared files',async()=>{
    const project=await Project.create({projectName:'Disposable',companyId:company.id,status:'ACTIVE'})
    const projectPath='projects/'+project.id
    await call(buyer,projectPath,'delete').expect(403)
    await call(admin,projectPath+'/documents','post').field('visibility','PUBLIC')
      .attach('files',Buffer.from('Project spec'),'spec.txt').expect(201)
    const document=(await call(admin,projectPath).expect(200)).body.documents[0]
    const filePath=projectPath+'/documents/'+document._id
    await call(admin,projectPath,'delete').expect(409)
    await call(agent,filePath,'delete').expect(403)
    await Ticket.updateOne({_id:ticket._id},{$push:{attachments:document._id}})
    await call(admin,filePath,'delete').expect(409)
    await Ticket.updateOne({_id:ticket._id},{$pull:{attachments:document._id}})
    await call(admin,filePath,'delete').expect(204)
    await call(admin,filePath).expect(404)
    assert.equal((await Attachment.findById(document._id).select('+content')).content,undefined)
    await Ticket.updateOne({_id:ticket._id},{$set:{projectId:project.id}})
    await call(admin,projectPath,'delete').expect(409)
    await call(admin,projectPath+'/status','patch').send({status:'ARCHIVED'}).expect(200)
    await Ticket.updateOne({_id:ticket._id},{$unset:{projectId:1}})
    await call(admin,projectPath,'delete').expect(204)
    await call(admin,projectPath).expect(404)
    assert.equal((await call(admin,'projects?deleted=true').expect(200)).body.total,1)
    await call(admin,projectPath+'/restore','patch').expect(204)
    await call(admin,projectPath).expect(200)
  })

  await t.test('Customer cancellation and attachment removal preserve notes and restrict ownership',async()=>{
    const own=(await call(buyer,'tickets','post').field(issueData).attach('files',Buffer.from('Sample'),'sample.txt').expect(201)).body
    const ownPath='tickets/'+own._id
    const file=ownPath+'/attachments/'+own.attachments[0]
    await call(peer,file,'delete').expect(404)
    await call(buyer,file,'delete').expect(204)
    await call(buyer,file).expect(404)
    assert.deepEqual((await call(buyer,ownPath).expect(200)).body.attachments,[])
    await call(peer,ownPath+'/cancel','patch').send({version:0}).expect(404)
    await call(agent,ownPath+'/cancel','patch').send({version:0}).expect(404)
    assert.equal((await call(buyer,ownPath+'/cancel','patch').send({version:0}).expect(200)).body.status,'CANCELLED')
    await call(buyer,ownPath+'/comments','post').send({message:'Too late'}).expect(422)
    await Ticket.updateOne({_id:ticket._id},{$set:{assignedAgentId:agent.id,status:'IN_PROGRESS'}})
    await call(agent,path+'/cancel','patch').send({version:0}).expect(403)
    await call(buyer,path+'/cancel','patch').send({version:0}).expect(422)
    const reply=(await call(agent,path+'/comments','post').field('message','Work in progress')
      .attach('files',Buffer.from('Temporary reply'),'reply.txt').expect(201)).body
    const note=(await call(agent,path+'/comments','post').field({message:'Private investigation',visibility:'INTERNAL'})
      .attach('files',Buffer.from('Investigation record'),'private.txt').expect(201)).body
    await call(agent,path+'/attachments/'+note.attachments[0]._id,'delete').expect(404)
    await call(buyer,path+'/attachments/'+reply.attachments[0]._id,'delete').expect(404)
    await call(agent,path+'/attachments/'+reply.attachments[0]._id,'delete').expect(204)
    assert.ok(await Comment.exists({_id:reply._id,message:'Work in progress'}))
  })

  await t.test('Ticket soft deletion refreshes counts and preserves authorized history',async()=>{
    assert.equal((await call(admin,'analytics/admin').expect(200)).body.total,2)
    await call(agent,path,'delete').send({version:0}).expect(403)
    await call(buyer,path,'delete').send({version:0}).expect(403)
    await call(admin,path,'delete').send({version:1}).expect(409)
    await call(admin,path,'delete').send({version:0}).expect(204)
    assert.equal((await call(admin,'analytics/admin').expect('X-Cache','MISS').expect(200)).body.total,1)
    assert.equal((await call(admin,'overview').expect(200)).body.total,1)
    assert.equal((await call(admin,'tickets?deleted=true').expect(200)).body.items[0]._id,ticket._id)
    await call(buyer,'tickets?deleted=true').expect(403)
    await call(buyer,path).expect(404)
    await call(agent,path).expect(404)
    const history=(await call(admin,path+'/history').expect(200)).body
    assert.equal(history.at(-1).action,'Deleted')
    assert.ok((await call(admin,path+'/comments').expect(200)).body.items.length)
    assert.ok(events.some(event=>event.ticketId===ticket._id&&event.previous?.deleted))
    await call(admin,path+'/restore','patch').send({version:1}).expect(204)
    await call(buyer,path).expect(200)
    assert.equal((await call(admin,'analytics/admin').expect(200)).body.total,2)
    await call(admin,'agents/'+agent.id,'delete').expect(409)
  })

  await t.test('Soft deletion keeps incident links and published article history recoverable',async()=>{
    const incident=await Incident.create({title:'Setup incident',tickets:[ticket._id],createdBy:admin.id})
    await call(agent,'incidents/'+incident.id,'delete').expect(403)
    await call(admin,'incidents/'+incident.id,'delete').expect(204)
    assert.equal((await call(admin,'incidents').expect(200)).body.total,0)
    assert.equal((await Incident.findById(incident.id)).tickets[0].toString(),ticket._id)
    await call(admin,'incidents/'+incident.id+'/restore','patch').expect(204)
    const article=await KnowledgeArticle.create({title:'Setup help',content:'Instructions',published:true,createdBy:agent.id})
    await call(agent,'knowledge/'+article.id,'delete').expect(403)
    await call(admin,'knowledge/'+article.id,'delete').expect(204)
    await call(buyer,'knowledge/'+article.id).expect(404)
    await call(admin,'knowledge/'+article.id+'/restore','patch').expect(204)
    await call(buyer,'knowledge/'+article.id).expect(200)
  })

  await t.test('Notification dismissals are scoped to the owner and survive redelivery',async()=>{
    const saved=await Ticket.findById(ticket._id)
    const event=job(saved,agent,'reply','A public reply')
    const process=processor()
    await process(event)
    const item=await Notification.findOne({userId:buyer.id,eventId:event.eventId})
    assert.ok(item)
    await call(peer,'notifications/'+item.id,'delete').expect(404)
    await call(buyer,'notifications/'+item.id,'delete').expect(204)
    await process(event)
    assert.ok((await Notification.findById(item.id)).deletedAt)
    assert.ok(!(await call(buyer,'notifications').expect(200)).body.items.some(n=>n._id===item.id))
    await call(admin,'notifications','delete').expect(200)
    assert.equal((await call(admin,'notifications').expect(200)).body.total,0)
    assert.ok(await Notification.exists({eventId:event.eventId,userId:buyer.id}))
  })
})
