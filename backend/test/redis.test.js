import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import request from 'supertest'
import {randomUUID} from 'node:crypto'
import {createClient} from 'redis'
import {User,Company} from '../models/accounts.js'
import {Department,Project} from '../models/directory.js'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {io} from 'socket.io-client'

test('Redis availability and scoped analytics',{skip:process.env.TEST_REDIS!=='1'},async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  const {env}=await import('../config/env.js')
  assert.equal(env.MONGODB_URI,process.env.MONGODB_URI)
  const {connect}=await import('../config/db.js')
  const {issue}=await import('../middleware/auth.js')
  const {createStore}=await import('../config/redis.js')
  const {attachSockets}=await import('../config/socket.js')
  const app=(await import('../app.js')).default
  const store=createStore()
  app.locals.store=store
  const monitor=createClient({url:env.REDIS_URL,socket:{reconnectStrategy:false}})
  monitor.on('error',()=>{})
  const server=createServer(app)
  const hub=attachSockets(server,app)
  const api=request(server)
  const sockets=[]
  t.after(async()=>{
    sockets.forEach(socket=>socket.disconnect())
    await hub.close()
    await store.stop()
    if(monitor.isReady)monitor.destroy()
    if(mongoose.connection.name===db)await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await monitor.connect()
  await store.start()
  await connect()
  assert.equal(mongoose.connection.name,db)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const category='PCB Design and Hardware'
  const department=await Department.create({name:'Hardware',categories:[category],issueTypes:['Voltage']})
  const make=async(name,role)=>{
    const company=role==='CUSTOMER'?await Company.create({companyName:name,key:name,isActive:true}):null
    return User.create({role,name,email:name+'@example.com',companyId:company?.id,password:randomUUID(),
      isActive:true,departmentId:department.id,skills:['PCB']})
  }
  const admin=await make('Admin','ADMIN')
  const buyer=await make('Buyer','CUSTOMER')
  const other=await make('Other','CUSTOMER')
  const project=await Project.create({projectName:'Board validation',companyId:buyer.companyId,status:'ACTIVE'})
  await User.updateOne({_id:buyer.id},{$set:{selectedProjectIds:[project.id]}})
  const agent=await make('Agent','SUPPORT_AGENT')
  const second=await make('Second','SUPPORT_AGENT')
  const call=(user,path,method='get')=>api[method]('/api/'+path).set('Authorization','Bearer '+issue(user))
  const stats='analytics/customer',availability='agents/availability'
  const payload={subject:'PCB failure',description:'Validation',issueType:'Voltage',priority:'High',category,projectId:project.id}
  await call(buyer,stats).expect('X-Cache','MISS')
  await call(buyer,stats).expect('X-Cache','HIT')
  await call(buyer,'analytics/admin').expect(403)
  await call(buyer,availability).expect(403)
  await User.updateMany({role:'SUPPORT_AGENT'},{availability:'Unavailable'})
  const {body}=await call(buyer,'tickets','post').send(payload).expect(201)
  assert.equal((await call(buyer,stats).expect('X-Cache','MISS')).body.total,1)
  assert.equal((await call(other,stats)).body.total,0)
  const options='assignment-options/'+body._id
  await call(agent,options).expect(403)
  async function online(user){
    const socket=io('http://127.0.0.1:'+server.address().port,{auth:{token:issue(user)},transports:['websocket']})
    sockets.push(socket)
    await once(socket,'connect',{signal:AbortSignal.timeout(6000)})
    return socket
  }
  assert.equal(body.status,'OPEN')
  await User.updateMany({role:'SUPPORT_AGENT'},{availability:'Available'})
  const first=await online(agent)
  const tab=await online(agent)
  await online(second)
  const key=store.prefix+'presence:'+agent.id
  // The Socket.IO handshake can finish before Redis commits the first heartbeat.
  for(let i=0;i<100 && !(await monitor.exists(key));i++)await new Promise(resolve=>setTimeout(resolve,30))
  const ttl=await monitor.ttl(key)
  assert.ok(ttl>0 && ttl<=45)
  await call(agent,availability,'patch').send({status:'Away',agentId:second.id}).expect(400)
  await call(agent,availability,'patch').send({status:'Busy'}).expect(200)
  assert.equal(await monitor.get(key),'Busy')
  assert.equal((await call(admin,options)).body.suggestion,second.id)
  first.disconnect()
  await call(agent,availability,'patch').send({status:'Available'}).expect(200)
  assert.equal((await call(admin,options).expect(200)).body.suggestion,agent.id)
  await call(admin,'tickets/'+body._id+'/assign','patch').send({agentId:agent.id,version:0}).expect(200)
  assert.equal((await call(agent,'analytics/agent')).body.total,1)
  assert.equal((await call(buyer,stats)).body.counts.ASSIGNED,1)
  const received=once(sockets.at(-1),'ticket:assigned',{signal:AbortSignal.timeout(10000)})
  const next=await call(buyer,'tickets','post').send(payload).expect(201)
  assert.equal(next.body.assignedAgentId,second.id)
  assert.equal((await received)[0].ticketId,next.body._id)
  assert.equal((await call(admin,'assignment-options/'+next.body._id)).body.suggestion,agent.id)
  tab.disconnect()
  for(let i=0;i<50&&await monitor.exists(key);i++)await new Promise(resolve=>setTimeout(resolve,20))
  assert.equal(await monitor.exists(key),0)
  await store.stop()
  assert.equal((await call(admin,'analytics/admin').expect('X-Cache','BYPASS')).body.total,2)
  const offline=await call(buyer,'tickets','post').send(payload).expect(201)
  assert.equal(offline.body.status,'ASSIGNED')
  assert.equal(offline.body.assignedAgentId,agent.id)
  assert.equal(offline.body.departmentId,department.id)
  assert.equal((await call(admin,availability)).body[second.id],'Available')
})

