import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import mongoose from 'mongoose'
import {io as client} from 'socket.io-client'
import {createServer} from 'node:http'
import {once} from 'node:events'
import request from 'supertest'
import {User,Company} from '../models/accounts.js'

test('Live ticket delivery',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.SMTP_URL=''
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  const {processor}=await import('../workers/notifications.js')
  const {drain}=await import('../config/rabbitmq.js')
  const {connect}=await import('../config/db.js')
  const {issue}=await import('../middleware/auth.js')
  const {attachSockets}=await import('../config/socket.js')
  const app=(await import('../app.js')).default
  const server=createServer(app)
  const io=attachSockets(server,app)
  const clients=[]
  t.after(async()=>{
    clients.forEach(c=>c.disconnect())
    await io.close()
    if(mongoose.connection.name===db)await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await connect()
  assert.equal(mongoose.connection.name,db)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port
  const api=request(url)
  const company=key=>Company.create({key,companyName:key,isActive:true})
  const account=async(name,role,companyId)=>{
    const user=await User.create({name,role,companyId,password:randomUUID(),email:name+'@example.com',isActive:true})
    return {id:user.id,token:issue(user)}
  }
  const sharedCompany=await company('one')
  const buyer=await account('buyer','CUSTOMER',sharedCompany.id)
  const other=await account('other','CUSTOMER',sharedCompany.id)
  const {Project}=await import('../models/directory.js')
  const project=await Project.create({projectName:'Board validation',companyId:sharedCompany.id,status:'ACTIVE'})
  await User.updateOne({_id:buyer.id},{$set:{selectedProjectIds:[project.id]}})
  const admin=await account('admin','ADMIN')
  const agent=await account('agent','SUPPORT_AGENT')
  const replacement=await account('replacement','SUPPORT_AGENT')
  const {Department}=await import('../models/directory.js')
  const team=await Department.create({name:'Engineering'})
  const nextTeam=await Department.create({name:'Operations'})
  await User.updateOne({_id:agent.id},{departmentId:team.id})
  await User.updateOne({_id:replacement.id},{departmentId:nextTeam.id})
  const {createStore}=await import('../config/redis.js')
  app.locals.store=createStore()
  t.after(()=>app.locals.store.stop())
  function open(token){
    const socket=client(url,{extraHeaders:{Cookie:'caliberconnect_session='+token},reconnection:false,transports:['websocket']})
    clients.push(socket)
    return socket
  }
  const wait=(socket,event)=>once(socket,event,{signal:AbortSignal.timeout(6000)}).then(([v])=>v)
  const call=(user,method,path,data)=>api[method]('/api/'+path).set('Authorization','Bearer '+user.token).send(data)
  const connectAs=async user=>{
    const socket=open(user.token)
    await wait(socket,'connect')
    return socket
  }
  await t.test('Unauthenticated connection rejected',async()=>{
    const err=await wait(open('invalid'),'connect_error')
    assert.equal(err.message,'Sign in again')
  })
  const manager=await connectAs(admin)
  const online=wait(manager,'agent:availabilityChanged')
  const staff=await connectAs(agent)
  assert.deepEqual(await online,{agentId:agent.id,online:true,status:'Available'})
  await connectAs(replacement)
  const customer=await connectAs(buyer)
  const outsider=await connectAs(other)
  const leaked=[]
  outsider.onAny(event=>leaked.push(event))
  const created=wait(manager,'ticket:created')
  const alert=wait(manager,'notification:new')
  const ticket=(await call(buyer,'post','tickets',{subject:'Test',description:'Open issue',priority:'Medium',issueType:'Validation',category:'PCB Design and Hardware',projectId:project.id}).expect(201)).body
  await drain(processor(app.locals.live))
  const path='tickets/'+ticket._id
  const join=socket=>socket.timeout(5000).emitWithAck('ticket:join',ticket._id)
  await t.test('Only authorized ticket and user rooms',async()=>{
    assert.equal((await created).ticketId,ticket._id)
    assert.equal((await alert).number,ticket.ticketNumber)
    assert.equal((await join(customer)).ok,true)
    assert.equal((await join(outsider)).ok,false)
    assert.equal((await join(staff)).ok,false)
    assert.ok(io.sockets.sockets.get(customer.id).rooms.has('user:'+buyer.id))
    assert.ok(!io.sockets.sockets.get(outsider.id).rooms.has('user:'+admin.id))
  })
  await t.test('Assignment, status, priority and escalation arrive after save',async()=>{
    const assigned=wait(staff,'ticket:assigned')
    const status=wait(customer,'ticket:statusChanged')
    await call(admin,'patch',path+'/assign',{agentId:agent.id,version:0}).expect(200)
    assert.equal((await assigned).version,1)
    assert.equal((await status).version,1)
    assert.equal((await join(staff)).ok,true)
    const updated=wait(staff,'ticket:updated')
    await call(admin,'patch',path+'/priority',{priority:'High',version:1}).expect(200)
    assert.equal((await updated).version,2)
    const escalated=wait(customer,'ticket:escalated')
    await call(admin,'patch',path+'/escalate',{reason:'Urgent',version:2}).expect(200)
    assert.equal((await escalated).version,3)
  })
  await t.test('Private notes stay off customer sockets',async()=>{
    await join(manager)
    const received=[]
    customer.on('message:new',v=>received.push(v))
    const note=wait(manager,'message:new')
    await call(agent,'post',path+'/comments',{message:'Sensitive',visibility:'INTERNAL'}).expect(201)
    assert.equal((await note).ticketId,ticket._id)
    const reply=wait(customer,'message:new')
    await call(agent,'post',path+'/comments',{message:'Public'}).expect(201)
    assert.deepEqual(await reply,{ticketId:ticket._id,version:3})
    assert.equal(received.length,1)
    assert.deepEqual(leaked,[])
  })
  await t.test('Reassignment removes old access and logout revokes sockets',async()=>{
    const revoked=wait(staff,'ticket:revoked')
    const changed=wait(manager,'ticket:reassigned')
    await call(admin,'patch',path+'/reassign',{agentId:replacement.id,departmentId:nextTeam.id,reason:'Transfer',version:3}).expect(200)
    assert.equal((await revoked).ticketId,ticket._id)
    assert.equal((await changed).version,4)
    assert.equal((await join(staff)).ok,false)
    const offline=wait(manager,'agent:availabilityChanged')
    const disconnected=wait(staff,'disconnect')
    await call(agent,'post','auth/logout',{}).expect(200)
    await disconnected
    assert.deepEqual(await offline,{agentId:agent.id,online:false,status:'Offline'})
    await wait(open(agent.token),'connect_error')
  })
  await t.test('Deletion revokes the customer room and restoration refreshes the queue',async()=>{
    const revoked=wait(customer,'ticket:revoked')
    await call(admin,'delete',path,{version:4}).expect(204)
    assert.equal((await revoked).ticketId,ticket._id)
    assert.equal((await join(customer)).ok,false)
    const restored=wait(customer,'ticket:updated')
    await call(admin,'patch',path+'/restore',{version:5}).expect(204)
    assert.deepEqual(await restored,{ticketId:ticket._id,version:6})
    assert.equal((await join(customer)).ok,true)
    assert.deepEqual(leaked,[])
  })
})



