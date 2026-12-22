import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import bcrypt from 'bcrypt'

test('Individual customer projects and tickets for Dilaka, Divya, and Anand',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  process.env.SMTP_URL=''
  const {connect}=await import('../config/db.js')
  const {Company,User}=await import('../models/accounts.js')
  const {Project,Department}=await import('../models/directory.js')
  const {drain}=await import('../config/rabbitmq.js')
  const {processor}=await import('../workers/notifications.js')
  const app=(await import('../app.js')).default
  const api=request(app)
  t.after(async()=>{
    if(mongoose.connection.name===db)await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await connect()
  const cache=new Map()
  app.locals.store={
    invalidate(){cache.clear()},
    async cached(group,key,ttl,load){
      if(cache.has(key))return {source:'HIT',data:cache.get(key)}
      const data=await load()
      cache.set(key,data)
      return {source:'MISS',data}
    }
  }
  const company=await Company.create({companyName:'Intell Technologies',key:'intell',isActive:true})
  const category='Hardware Engineering',issueType='PCB Validation Failure'
  const department=await Department.create({name:category,categories:[category],issueTypes:[issueType]})
  const projects=await Project.create([
    {projectName:'PCB Design & Validation Platform',companyId:company.id,status:'ACTIVE'},
    {projectName:'Demo Smart PCB Validation Platform',companyId:company.id,status:'ACTIVE',
      components:[{name:'Validation Engine',category,departmentId:department.id,status:'ACTIVE'}]}
  ])
  const [design,demo]=projects
  const password=randomUUID(),hash=await bcrypt.hash(password,4)
  async function login(name,role,extra={}){
    const email=name.toLowerCase()+'@example.com'
    const account=await User.create({name,email,password:hash,role,isActive:true,...extra})
    const response=await api.post('/api/auth/login').send({email,password}).expect(200)
    const cookie=response.headers['set-cookie'].find(value=>value.startsWith('caliberconnect_session=')).split(';')[0]
    return {id:account.id,cookie}
  }
  const dilaka=await login('Dilaka','CUSTOMER',{companyId:company.id,selectedProjectIds:[design.id]})
  const divya=await login('Divya','CUSTOMER',{companyId:company.id,selectedProjectIds:[demo.id]})
  const anand=await login('Anand','CUSTOMER',{companyId:company.id,selectedProjectIds:[design.id]})
  const empty=await login('Empty','CUSTOMER',{companyId:company.id,selectedProjectIds:[]})
  const admin=await login('Admin','ADMIN')
  const agent=await login('Agent','SUPPORT_AGENT',{departmentId:department.id})
  const call=(user,path,method='get')=>api[method]('/api/'+path).set('Cookie',user.cookie)
  for(const [customer,project] of [[dilaka,design],[divya,demo],[anand,design]]){
    const {body}=await call(customer,'projects').expect(200)
    assert.deepEqual(body.items.map(item=>item._id),[project.id])
    await call(customer,'projects/'+project.id).expect(200)
  }
  const payload={projectId:design.id,subject:'Board readings',description:'Measurements are out of tolerance',
    category,issueType,priority:'High'}
  await call(divya,'projects/'+design.id).expect(404)
  await call(divya,'tickets','post').send(payload).expect(403,{message:'You are not authorized to raise a ticket for this project because it is not assigned to your account.'})
  assert.deepEqual((await call(empty,'projects').expect(200)).body.items,[])
  await call(empty,'tickets','post').send(payload).expect(403,{message:'You are not authorized to raise a ticket for this project because it is not assigned to your account.'})
  const first=(await call(dilaka,'tickets','post').send(payload).expect(201)).body
  const second=(await call(divya,'tickets','post').send({...payload,projectId:demo.id,
    projectComponentId:demo.components[0].id,subject:'Validation engine error'}).expect(201)).body
  assert.equal(second.assignedAgentId,agent.id)
  assert.equal(second.customerId,divya.id)
  const sharedThird=(await call(anand,'tickets','post').send(payload).expect(201)).body
  for(const [user,ticket,total] of [[divya,second,1],[dilaka,first,1],[anand,sharedThird,1]]){
    assert.deepEqual((await call(user,'tickets').expect(200)).body.items.map(item=>item._id),[ticket._id])
    assert.equal((await call(user,'overview').expect(200)).body.total,total)
    assert.equal((await call(user,'analytics/customer').expect(200)).body.total,total)
  }
  await call(divya,'tickets/'+first._id).expect(404)
  await call(divya,'tickets/'+first._id+'/history').expect(404)
  await call(divya,'tickets/'+first._id+'/comments').expect(404)
  await call(divya,'tickets/'+first._id+'/comments','post').send({message:'Should fail'}).expect(404)
  assert.equal((await call(divya,'tickets?projectId='+design.id).expect(200)).body.total,0)
  assert.equal((await call(divya,'tickets?search=Board').expect(200)).body.total,0)
  assert.deepEqual((await call(anand,'projects/'+design.id).expect(200)).body.tickets.map(item=>item._id),[sharedThird._id])
  assert.equal((await call(admin,'projects').expect(200)).body.total,2)
  assert.equal((await call(admin,'tickets').expect(200)).body.total,3)
  assert.equal((await call(agent,'tickets?mine=true').expect(200)).body.total,3)
  await call(admin,'customers/'+divya.id,'put').send({name:'Divya',email:'divya@example.com',isActive:true,projectIds:[demo.id,design.id]}).expect(200)
  await call(divya,'projects/'+design.id).expect(200)
  const assignedTicket=(await call(divya,'tickets','post').send({...payload,subject:'Newly assigned project ticket'}).expect(201)).body
  await call(admin,'customers/'+divya.id,'put').send({name:'Divya',email:'divya@example.com',isActive:true,projectIds:[demo.id]}).expect(200)
  await call(divya,'tickets','post').send({...payload,subject:'Removed project ticket'}).expect(403)
  const preserved=(await call(divya,'tickets/'+assignedTicket._id).expect(200)).body
  assert.equal(preserved.projectId,null)
  await call(agent,'tickets/'+first._id+'/comments','post').send({message:'Hardware reply'}).expect(201)
  await call(agent,'tickets/'+second._id+'/comments','post').send({message:'Validation reply'}).expect(201)
  await drain(processor())
  const inbox=(await call(divya,'notifications').expect(200)).body.items
  assert.ok(inbox.some(item=>item.replyPreview==='Validation reply'))
  assert.ok(inbox.every(item=>item.ticketId===second._id))
  await call(admin,'customers/'+divya.id,'put').send({name:'Divya',email:'divya@example.com',isActive:true,projectIds:[]}).expect(200)
  await call(divya,'projects/'+demo.id).expect(404)
  const ownTicket=(await call(divya,'tickets/'+second._id).expect(200)).body
  assert.equal(ownTicket.projectId,null)
  assert.equal(ownTicket.projectName,demo.projectName)
  assert.ok(await call(admin,'tickets/'+assignedTicket._id).expect(200))
})
