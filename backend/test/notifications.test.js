import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import mongoose from 'mongoose'
import request from 'supertest'
import amqp from 'amqplib'

async function until(predicate){
  for(let i=0;i<120;i++){
    const result=await predicate()
    if(result)return result
    await sleep(100)
  }
  throw Error('Timed out waiting for notification')
}

test('Notification outbox and inbox',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  process.env.SMTP_URL=''
  const {env}=await import('../config/env.js')
  assert.equal(env.MONGODB_URI,process.env.MONGODB_URI)
  const {connect}=await import('../config/db.js')
  const {issue}=await import('../middleware/auth.js')
  const {User,Company}=await import('../models/accounts.js')
  const {Project}=await import('../models/directory.js')
  const {Notification}=await import('../models/notification.js')
  const {Ticket}=await import('../models/ticket.js')
  const {drain,openBroker}=await import('../config/rabbitmq.js')
  const {processor}=await import('../workers/notifications.js')
  const api=request((await import('../app.js')).default)
  t.after(async()=>{
    if(mongoose.connection.name===db)await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await connect()
  assert.equal(mongoose.connection.name,db)
  const company=await Company.create({key:'demo',companyName:'Demo',isActive:true})
  const account=role=>User.create({name:role,email:role+'@example.com',role,companyId:company.id,isActive:true,password:randomUUID()})
  const customer=await account('CUSTOMER'),admin=await account('ADMIN')
  const project=await Project.create({projectName:'Support portal',companyId:company.id,status:'ACTIVE'})
  await User.updateOne({_id:customer.id},{$set:{selectedProjectIds:[project.id]}})
  const call=(user,path,method='get')=>api[method]('/api/'+path).set('Authorization','Bearer '+issue(user))
  const payload={subject:'Test',description:'Issue',category:'Other Technical Support',priority:'Low',issueType:'Test',projectId:project.id}
  const {body}=await call(customer,'tickets','post').send(payload).expect(201)
  assert.ok(!body.pending)
  await assert.rejects(drain(async()=>{throw Error('Broker unavailable')}))
  const ticket=await Ticket.findById(body._id)
  assert.equal(ticket.pending.length,1)
  const events=[]
  const handle=processor({notify:async(user,item)=>{
    assert.ok(await Notification.exists({_id:item.id,userId:user}))
    events.push(item.id)
  }})
  await drain(handle)
  await handle(ticket.pending[0])
  assert.equal(events.length,1)
  assert.equal((await Ticket.findById(body._id)).version,0)
  const inbox='notifications'
  const list=await call(admin,inbox).expect(200)
  assert.equal(list.body.unreadCount,1)
  assert.equal((await call(customer,inbox)).body.total,0)
  const read=inbox+'/'+events[0]+'/read'
  await call(customer,read,'patch').expect(404)
  await call(admin,read,'patch').expect(200)
  assert.equal((await call(admin,inbox)).body.unreadCount,0)
  await call(customer,'tickets/'+body._id+'/comments','post').send({message:'Update'}).expect(201)
  await drain(handle)
  const adminReplies=await call(admin,inbox+'?unread=true').expect(200)
  assert.equal(adminReplies.body.items[0].replyPreview,'Update')
  assert.equal((await call(admin,inbox+'/read-all','patch')).body.updated,1)
  assert.equal((await call(admin,inbox+'?unread=true')).body.total,0)
  await t.test('RabbitMQ confirms, retry, dead letter and redelivery',{skip:process.env.TEST_RABBITMQ!=='1'},async()=>{
    const name='caliber.test.'+randomUUID()
    const conn=await amqp.connect(env.RABBITMQ_URL,{timeout:4000})
    const monitor=await conn.createChannel()
    let broker,attempts=0,failures=0
    try{
      broker=await openBroker(async job=>{
        if(job.poison){failures++;throw Error('poison')}
        if(++attempts===1)throw Error('transient')
        await handle(job)
      },name,150)
      const {Department}=await import('../models/directory.js')
      const dept=await Department.create({name:'Support',categories:[payload.category],issueTypes:[payload.issueType]})
      const agent=await account('SUPPORT_AGENT')
      agent.departmentId=dept.id
      await agent.save()
      const app=(await import('../app.js')).default
      app.locals.store={routingPresence:async()=>({[agent.id]:'Available'}),invalidate(){}}
      const created=await call(customer,'tickets','post').send(payload).expect(201)
      const event=(await Ticket.findById(created.body._id)).pending[0]
      assert.equal(event.type,'autoAssigned')
      await drain(broker.send)
      await until(async()=>await Notification.countDocuments()===4)
      assert.equal(attempts,2)
      await broker.send(event)
      await until(async()=>attempts>=3)
      await broker.send({poison:true})
      await until(async()=>(await monitor.checkQueue(name+'.dead')).messageCount===1)
      assert.equal(failures,4)
      assert.equal(await Notification.countDocuments({eventId:event.eventId}),2)
      assert.ok(await Notification.exists({eventId:event.eventId,userId:agent.id}))
      assert.equal((await monitor.checkQueue(name)).messageCount,0)
    }finally{
      await broker?.close()
      for(const suffix of ['','.retry','.dead'])await monitor.deleteQueue(name+suffix)
      await conn.close()
    }
  })
  await t.test('Public reply previews reach the customer and assigned agent',async()=>{
    const {Department}=await import('../models/directory.js')
    const department=await Department.create({name:'Software Development'})
    const agent=await User.create({name:'Reply agent',email:'reply-agent@example.com',
      role:'SUPPORT_AGENT',isActive:true,password:randomUUID()})
    await Ticket.updateOne({_id:body._id},{$set:{assignedAgentId:agent.id,departmentId:department.id}})
    const comments='tickets/'+body._id+'/comments'
    await call(customer,comments,'post').send({message:'Can you check my installation?'}).expect(201)
    await call(agent,comments,'post').send({message:'I will check the installation.'}).expect(201)
    await call(agent,comments,'post').send({message:'Private diagnosis',visibility:'INTERNAL'}).expect(201)
    await drain(handle)
    const agentInbox=(await call(agent,inbox).expect(200)).body.items
    const customerInbox=(await call(customer,inbox).expect(200)).body.items
    assert.deepEqual(agentInbox.filter(item=>item.type==='reply').map(item=>item.replyPreview),['Can you check my installation?'])
    assert.deepEqual(customerInbox.filter(item=>item.type==='reply').map(item=>item.replyPreview),['I will check the installation.'])
    for(const inboxItems of [agentInbox,customerInbox]){
      assert.equal(inboxItems.find(item=>item.type==='reply').title,'New reply · Software Development')
    }
    assert.equal(await Notification.countDocuments({replyPreview:'Private diagnosis'}),0)
  })
})
