import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'

test('Private ticket collaboration, invitations, investigation notes and authorization',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  process.env.SMTP_URL=''
  const {connect}=await import('../config/db.js')
  const {User,Company}=await import('../models/accounts.js')
  const {Department}=await import('../models/directory.js')
  const {Ticket}=await import('../models/ticket.js')
  const {InvestigationNote}=await import('../models/collaboration.js')
  const {Notification}=await import('../models/notification.js')
  const {processor}=await import('../workers/notifications.js')
  const {issue}=await import('../middleware/auth.js')
  const app=(await import('../app.js')).default
  const api=request(app)
  t.after(async()=>{if(mongoose.connection.name===db)await mongoose.connection.dropDatabase();await mongoose.disconnect()})
  await connect()
  app.locals.store={presence:async ids=>Object.fromEntries(ids.map(id=>[id,'Available'])),invalidate(){}}
  const company=await Company.create({companyName:'Collaboration Test',key:'collaboration-'+randomUUID(),isActive:true})
  const hardware=await Department.create({name:'Hardware Team '+randomUUID(),categories:['Hardware'],issueTypes:['Electrical']})
  const software=await Department.create({name:'Software Team '+randomUUID()})
  const otherDepartment=await Department.create({name:'Other Team '+randomUUID()})
  async function account(name,role,departmentId){
    return User.create({name,email:name.toLowerCase()+'-'+randomUUID()+'@example.com',password:randomUUID(),role,departmentId,
      companyId:role==='CUSTOMER'?company.id:undefined,isActive:true,approvalStatus:'APPROVED',availability:'Available',workloadLimit:20})
  }
  const admin=await account('Admin','ADMIN')
  const customer=await account('Buyer','CUSTOMER')
  const primary=await account('Primary','SUPPORT_AGENT',hardware.id)
  const invited=await account('Invited','SUPPORT_AGENT',software.id)
  const second=await account('Second','SUPPORT_AGENT',software.id)
  const unrelated=await account('Unrelated','SUPPORT_AGENT',otherDepartment.id)
  const ticket=await Ticket.create({ticketNumber:'CC-'+randomUUID().slice(0,10).toUpperCase(),subject:'Board validation failure',
    description:'Validation results are outside the expected range',category:'Hardware',issueType:'Electrical',priority:'High',
    status:'IN_PROGRESS',companyId:company.id,customerId:customer.id,departmentId:hardware.id,assignedAgentId:primary.id,assignedAt:new Date(),responseDeadline:new Date(Date.now()+60000)})
  const call=(user,path,method='get')=>api[method]('/api/'+path).set('Authorization','Bearer '+issue(user))
  const base=`tickets/${ticket.id}/collaboration`

  await t.test('Cross-department agents can be invited; duplicates and unauthorized access are rejected',async()=>{
    const candidates=(await call(primary,base+'/agents?departmentId='+software.id).expect(200)).body.items
    assert.ok(candidates.some(agent=>agent._id===invited.id&&agent.departmentName===software.name))
    await call(unrelated,base+'/invitations','post').send({agentIds:[invited.id],reason:'Need software review'}).expect(403)
    await call(primary,base+'/invitations','post').send({agentIds:[invited.id,second.id],reason:'Need software review'}).expect(201)
    await call(primary,base+'/invitations','post').send({agentIds:[invited.id],reason:'Duplicate'}).expect(409)
    const current=await Ticket.findById(ticket.id)
    assert.equal(String(current.assignedAgentId),primary.id)
    assert.equal(current.collaborators.length,2)
    await call(customer,base).expect(404)
    await call(unrelated,'tickets/'+ticket.id).expect(404)
    await call(invited,'tickets/'+ticket.id).expect(200)
    await call(invited,base+'/messages').expect(403)
  })

  await t.test('Invitations can be accepted or declined and only accepted agents can discuss internally',async()=>{
    await call(invited,base+`/invitations/${invited.id}/respond`,'post').send({decision:'ACCEPTED'}).expect(200)
    await call(second,base+`/invitations/${second.id}/respond`,'post').send({decision:'DECLINED'}).expect(200)
    await call(invited,base+'/messages','post').send({message:'The API response points to a timing issue.'}).expect(201)
    assert.equal((await call(invited,base+'/messages').expect(200)).body.items.length,1)
    await call(unrelated,base+'/messages').expect(404)
    await call(customer,base+'/messages').expect(404)
    await call(customer,`tickets/${ticket.id}/comments?visibility=INTERNAL`).expect(403)
    const stillOwned=await Ticket.findById(ticket.id)
    assert.equal(String(stillOwned.assignedAgentId),primary.id)
  })

  await t.test('Investigation notes persist with audit history and remain private',async()=>{
    const created=(await call(invited,base+'/notes','post').send({technicalFindings:'Firmware retries the malformed packet.',
      investigationSteps:'Capture the payload and compare retry timestamps.',identifiedCause:'Packet framing mismatch',
      suggestedNextAction:'Review the parser retry branch.'}).expect(201)).body
    assert.equal(created.authorId._id,invited.id)
    await call(customer,base+'/notes').expect(404)
    await call(unrelated,base+'/notes').expect(404)
    const updated=(await call(invited,base+'/notes/'+created._id,'patch').send({technicalFindings:'Confirmed packet framing mismatch.',
      investigationSteps:'Captured and compared retry timestamps.',identifiedCause:'Packet framing mismatch',
      suggestedNextAction:'Patch the parser retry branch.'}).expect(200)).body
    assert.equal(updated.history.length,1)
    assert.equal((await call(primary,base+'/notes').expect(200)).body.items.length,1)
    assert.equal(await InvestigationNote.countDocuments({ticketId:ticket.id}),1)
  })

  await t.test('Completion notifies the primary assignee and does not resolve the ticket; removal revokes access',async()=>{
    await call(invited,base+`/participants/${invited.id}/status`,'patch').send({status:'ACTIVE'}).expect(200)
    await call(invited,base+`/participants/${invited.id}/status`,'patch').send({status:'COMPLETED'}).expect(200)
    const current=await Ticket.findById(ticket.id)
    assert.equal(current.status,'IN_PROGRESS')
    assert.equal(String(current.assignedAgentId),primary.id)
    const jobs=current.pending.filter(job=>job.type.startsWith('collaboration'))
    assert.ok(jobs.some(job=>job.type==='collaborationCompleted'&&job.recipientId===primary.id))
    assert.ok(jobs.some(job=>job.type==='collaborationAllCompleted'&&job.recipientId===primary.id))
    await processor()(jobs.find(job=>job.type==='collaborationInvited'))
    assert.ok(await Notification.exists({userId:invited.id,ticketId:ticket.id,type:'collaborationInvited'}))
    await call(admin,base+`/participants/${invited.id}`,'delete').expect(204)
    await call(invited,base).expect(404)
    await call(invited,base+'/notes').expect(404)
    assert.equal(String((await Ticket.findById(ticket.id)).assignedAgentId),primary.id)
  })
})
