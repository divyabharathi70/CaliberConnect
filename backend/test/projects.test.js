import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:http'
import request from 'supertest'
import mongoose from 'mongoose'
import {io as client} from 'socket.io-client'

test('Project management and component ticket routing',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  process.env.SMTP_URL=''
  const {connect}=await import('../config/db.js')
  const {User,Company}=await import('../models/accounts.js')
  const {Department}=await import('../models/directory.js')
  const {Ticket}=await import('../models/ticket.js')
  const {drain}=await import('../config/rabbitmq.js')
  const {processor}=await import('../workers/notifications.js')
  const {issue}=await import('../middleware/auth.js')
  const app=(await import('../app.js')).default
  const api=request(app)
  t.after(async()=>{
    if(mongoose.connection.name===db)await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await connect()
  const company=await Company.create({key:'buyer',companyName:'Buyer',isActive:true})
  const other=await Company.create({key:'other',companyName:'Other',isActive:true})
  const mapping=await Department.create({name:'API',categories:['Integration'],issueTypes:['Validation']})
  const destination=await Department.create({name:'Hardware'})
  const make=(name,role,extra={})=>User.create({name,role,email:name+'@example.com',password:randomUUID(),isActive:true,...extra})
  const admin=await make('Admin','ADMIN')
  const buyer=await make('Buyer','CUSTOMER',{companyId:company.id})
  const outsider=await make('Other','CUSTOMER',{companyId:other.id})
  const excluded=await make('Integration','SUPPORT_AGENT',{departmentId:mapping.id})
  const best=await make('First','SUPPORT_AGENT',{departmentId:destination.id})
  const busier=await make('Second','SUPPORT_AGENT',{departmentId:destination.id})
  const call=(user,path,method='get')=>api[method]('/api/'+path).set('Authorization','Bearer '+issue(user))
  const project={projectName:'PCB validation',projectKey:'PCB-VAL',companyId:company.id,status:'ACTIVE',
    projectManager:'Nisha',technologyStack:['React','MongoDB'],technicalNotes:'Staff details',
    departmentIds:[destination.id],startDate:'2026-01-01',expectedEndDate:'2026-02-01'}
  const created=(await call(admin,'projects','post').send(project).expect(201)).body.id
  await User.updateOne({_id:buyer.id},{$set:{selectedProjectIds:[created]}})
  const path='projects/'+created
  const input={name:'Validation engine',description:'Checks the board',category:'Integration',departmentId:destination.id,
    leadId:best.id,status:'ACTIVE'}
  await call(admin,path+'/components','post').send({...input,leadId:excluded.id}).expect(422)
  const component=(await call(admin,path+'/components','post').send(input).expect(201)).body.id
  await call(admin,path+'/components','post').send({...input,name:'Reporting'}).expect(201)
  const version=(await call(admin,path+'/versions','post').send({name:'First release',number:'1.0',
    releaseDate:'2026-01-01',status:'RELEASED',releaseNotes:'Initial release',description:'Release'}).expect(201)).body.id
  const data=(await call(admin,path).expect(200)).body
  assert.deepEqual(data.technologyStack,project.technologyStack)
  assert.equal(data.components.length,2)
  assert.equal(data.versions[0]._id,version)
  assert.ok(data.activity.length>=4)
  assert.equal((await call(admin,'projects?search=PCB-VAL&sort=projectName&departmentId='+destination.id).expect(200)).body.total,1)
  assert.equal((await call(buyer,path).expect(200)).body.technicalNotes,undefined)
  assert.equal((await call(buyer,path).expect(200)).body.technologyStack,undefined)
  await call(outsider,path).expect(404)
  await call(excluded,path).expect(404)
  await call(buyer,path,'put').send(project).expect(403)
  const {companyId,...edit}=project
  await call(admin,path,'put').send({...edit,description:'Updated',shareTechnicalDetails:true}).expect(200)
  const shared=(await call(buyer,path).expect(200)).body
  assert.deepEqual(shared.technologyStack,project.technologyStack)
  assert.equal(shared.projectManager,project.projectManager)
  assert.equal(shared.technicalNotes,undefined)
  await call(admin,path+'/documents','post').field('visibility','INTERNAL')
    .attach('files',Buffer.from('Specification'),'spec.txt').expect(201)
  const document=(await call(admin,path).expect(200)).body.documents[0]
  const download=path+'/documents/'+document._id
  await call(buyer,download).expect(404)
  await call(excluded,download).expect(404)
  await call(admin,path,'put').send({...edit,companyId:other.id}).expect(409)
  await Ticket.create({ticketNumber:'EXISTING',assignedAgentId:busier.id,status:'IN_PROGRESS'})
  const payload={projectId:created,projectComponentId:component,projectVersionId:version,
    subject:'Bad reading',description:'Voltage too high',category:'Integration',issueType:'Validation',priority:'High'}
  await call(outsider,'tickets','post').send(payload).expect(403)
  await call(buyer,'tickets','post').send({...payload,projectComponentId:new mongoose.Types.ObjectId().toString()}).expect(422)
  await call(buyer,'tickets','post').send({...payload,issueType:'Invented'}).expect(422)
  const ticket=(await call(buyer,'tickets','post').send(payload).expect(201)).body
  assert.equal(ticket.departmentId,destination.id)
  assert.equal(ticket.assignedAgentId,best.id)
  assert.ok((await Ticket.findById(ticket._id)).history.some(event=>event.action==='Routing'&&event.oldValue===mapping.name))
  const context=(await call(best,path).expect(200)).body
  assert.equal(context.technicalNotes,project.technicalNotes)
  assert.equal(context.tickets[0]._id,ticket._id)
  await call(best,download).expect(200)
  await drain(processor())
  const {body:inbox}=await call(best,'notifications').expect(200)
  assert.ok(inbox.items.some(item=>item.ticketId===ticket._id&&item.type==='autoAssigned'))
  assert.ok(inbox.items.some(item=>item.projectId===created&&item.type==='projectCreated'))
  await call(admin,'tickets/'+ticket._id+'/reassign','patch').send({version:0,agentId:busier.id,reason:'Review'}).expect(200)
  assert.equal((await call(best,'tickets?mine=true').expect(200)).body.total,0)
  await call(admin,path+'/status','patch').send({status:'ARCHIVED'}).expect(200)
  await call(buyer,'tickets','post').send(payload).expect(422)
  assert.equal((await call(buyer,'tickets/'+ticket._id).expect(200)).body.projectId._id,created)
  await call(admin,download,'delete').expect(204)
  await call(best,download).expect(404)
  await call(admin,path,'put').send({...edit,companyId:other.id}).expect(409)
  await t.test('Project refresh is delivered only to authorized sockets',async()=>{
    const {attachSockets}=await import('../config/socket.js')
    const server=createServer(app)
    const hub=attachSockets(server,app)
    const sockets=[]
    try{
      server.listen(0,'127.0.0.1')
      await once(server,'listening')
      const url='http://127.0.0.1:'+server.address().port
      for(const user of [buyer,outsider]){
        const socket=client(url,{auth:{token:issue(user)},transports:['websocket'],reconnection:false})
        sockets.push(socket)
        await once(socket,'connect',{signal:AbortSignal.timeout(8000)})
      }
      const [authorized,unauthorized]=sockets
      const updates=[]
      unauthorized.on('project:updated',message=>updates.push(message))
      const refreshed=once(authorized,'project:updated',{signal:AbortSignal.timeout(8000)})
      await call(admin,path,'put').send({...edit,status:'ARCHIVED',description:'Final documentation'}).expect(200)
      assert.deepEqual((await refreshed)[0],{projectId:created})
      await new Promise(resolve=>setTimeout(resolve,200))
      assert.deepEqual(updates,[])
    }finally{
      sockets.forEach(socket=>socket.disconnect())
      await hub.close()
    }
  })
})
