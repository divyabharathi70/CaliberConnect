import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import {User} from '../models/accounts.js'

test('Directory lifecycle and company boundaries',async t=>{
  const db='caliber_test_'+randomBytes(12).toString('hex')
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomBytes(48).toString('hex')
  const {connect}=await import('../config/db.js')
  const {issue}=await import('../middleware/auth.js')
  const api=request((await import('../app.js')).default)
  t.after(async()=>{
    if(mongoose.connection.name===db) await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await connect()
  const password=randomBytes(16).toString('hex')
  const admin=issue(await User.create({role:'ADMIN',email:'admin@example.com',name:'Admin',password,isActive:true}))
  const call=(path,method='get',token=admin)=>api[method]('/api/'+path).set(token.startsWith('caliberconnect_session=')?'Cookie':'Authorization',token.startsWith('caliberconnect_session=')?token:'Bearer '+token)
  const create=async(path,data)=>(await call(path,'post').send(data).expect(201)).body.id
  const login=async email=>(await api.post('/api/auth/login').send({email,password}).expect(200)).headers['set-cookie'].find(value=>value.startsWith('caliberconnect_session=')).split(';')[0]
  const company={companyName:'Alpha',contactEmail:'support@example.com',phone:'1234567890',isActive:true}
  const companyId=await create('companies',company)
  const other=await create('companies',{...company,companyName:'Beta'})
  await t.test('Admin-created customer starts pending and requires approval',async()=>{
    const result=await call('customers','post').send({name:'Needs approval',email:'needs-approval@example.com',companyId,password}).expect(201)
    const pending=await User.findById(result.body.id)
    assert.equal(pending.approvalStatus,'PENDING')
    assert.equal(pending.isActive,false)
    assert.equal(pending.approvalHistory[0].status,'PENDING')
    await api.post('/api/auth/login').send({email:pending.email,password}).expect(403,{message:'Your registration is awaiting admin approval.'})
    const requestList=(await call('customers/requests?status=PENDING').expect(200)).body
    const listed=requestList.items.find(item=>item._id===pending.id)
    assert.equal(requestList.summary.pending,1)
    assert.equal(listed.approvalStatus,'PENDING')
    assert.equal(listed.approvalHistory[0].adminId.name,'Admin')
    assert.equal((await call('customers').expect(200)).body.items.some(item=>item._id===pending.id),false)
    assert.equal((await call('customers/requests/'+pending.id).expect(200)).body.email,pending.email)
    await call('customers/'+pending.id+'/approval','patch').send({action:'APPROVE'}).expect(200)
    assert.equal((await User.findById(pending.id)).isActive,true)
    assert.equal((await User.findById(pending.id)).approvedBy.toString(),(await User.findOne({email:'admin@example.com'})).id)
    assert.ok((await User.findById(pending.id)).approvedAt instanceof Date)
    assert.equal((await call('customers').expect(200)).body.items.some(item=>item._id===pending.id),true)
    const approvedRequests=(await call('customers/requests?status=APPROVED').expect(200)).body
    assert.equal(approvedRequests.summary.approved,1)
    await api.post('/api/auth/login').send({email:pending.email,password}).expect(200)
  })
  const customer={name:'Customer',email:'customer@example.com',companyId,isActive:true}
  const customerId=await create('customers',{...customer,password})
  const token=await login(customer.email)
  const project={projectName:'Board validation',status:'Active'}
  const own=await create('projects',{...project,companyId})
  const foreign=await create('projects',{...project,companyId:other})
  await t.test('Customer account without selections has no project access',async()=>{
    const result=await call('projects','get',token).expect(200)
    assert.deepEqual(result.body.items,[])
    await call('projects/'+own,'get',token).expect(404)
    await call('projects/'+foreign,'get',token).expect(404)
    await call('projects?companyId='+other,'get',token).expect(403)
    await call('customers','get',token).expect(403)
    await call('projects','post',token).send(project).expect(403)
    await call('projects/'+own,'put').send({...project,companyId:other}).expect(409)
    await call('projects/'+own,'put').send({...project,status:'Completed'}).expect(200)
  })
  await t.test('Project selections are individual and protected during association',async()=>{
    const {Project}=await import('../models/directory.js')
    const second=await create('projects',{...project,projectName:'Dashboard',companyId})
    const secondCustomer={...customer,name:'Second customer',email:'second@example.com',password}
    await call('customers','post').send({...secondCustomer,projectIds:[own,foreign]}).expect(422)
    await call('customers','post').send({...secondCustomer,projectIds:[second]}).expect(201)
    const secondToken=await login(secondCustomer.email)
    const outsider={...customer,email:'outsider@example.com',companyId:other,password}
    await create('customers',outsider)
    const outsiderToken=await login(outsider.email)
    for(const [customerToken,expected] of [[token,[]],[secondToken,[second]]]){
      const {body}=await call('projects','get',customerToken).expect(200)
      assert.deepEqual(body.items.map(item=>item._id),expected)
      await call('projects/'+foreign,'get',customerToken).expect(404)
    }
    const {body}=await call('projects','get',outsiderToken).expect(200)
    assert.deepEqual(body.items,[])
    const directory=(await call('customers','get').expect(200)).body.items
    assert.deepEqual(directory.find(item=>item.email===customer.email).projects,[])
    assert.deepEqual(directory.find(item=>item.email===secondCustomer.email).projects.map(item=>item._id),[second])
    assert.deepEqual(directory.find(item=>item.email===outsider.email).projects,[])
    const editCustomer={name:customer.name,email:customer.email,isActive:true}
    await call('customers/'+customerId,'put').send({...editCustomer,projectIds:[foreign]}).expect(422)
    await call('customers/'+customerId,'put').send({...editCustomer,projectIds:[own]}).expect(200)
    assert.deepEqual((await call('customers/'+customerId).expect(200)).body.projects.map(item=>item._id),[own])
    await call('projects/'+own,'get',token).expect(200)
    assert.equal((await call('projects','get').expect(200)).body.total,3)
    await call('projects','post').send({projectName:'Unowned',status:'ACTIVE'}).expect(400)
    const legacy=await Project.collection.insertOne({projectName:'Legacy project',status:'ACTIVE',createdAt:new Date(),updatedAt:new Date()})
    const legacyPath='projects/'+legacy.insertedId
    await call(legacyPath,'get',token).expect(404)
    await call(legacyPath,'put').send({projectName:'Legacy project',status:'ACTIVE',companyId}).expect(200)
    await call(legacyPath,'get',secondToken).expect(404)
    await call(legacyPath,'put').send({projectName:'Legacy project',status:'ACTIVE',companyId:other}).expect(200)
    await call(legacyPath,'get',secondToken).expect(404)
    await call(legacyPath,'get',outsiderToken).expect(404)
  })
  await t.test('Agent assignment, validation, search and access',async()=>{
    const departmentId=await create('departments',{name:'Engineering',categories:['PCB Design']})
    const agent={name:'Agent',email:'agent@example.com',skills:['PCB'],departmentId,isActive:true}
    const agentId=await create('agents',{...agent,password})
    const staff=await login(agent.email)
    await call('customers','get',staff).expect(403)
    await call('agents/'+customerId).expect(404)
    await call('agents/'+agentId,'put').send({...agent,role:'ADMIN'}).expect(400)
    await call('agents/'+agentId,'put').send({...agent,departmentId:other}).expect(400)
    const list=await call('agents?search=pcb&limit=1').expect(200)
    assert.equal(list.body.total,1)
    assert.ok(!list.text.includes('password'))
    assert.equal((await call('departments/'+departmentId)).body.agents[0]._id,agentId)
    await call('agents?limit=101').expect(400)
    await call('customers/invalid').expect(400)
    await call('agents/'+agentId,'put').send({...agent,isActive:false}).expect(200)
    await call('auth/me','get',staff).expect(401)
  })
  await t.test('Disabling company or account blocks access',async()=>{
    await call('companies/'+companyId,'put').send({...company,isActive:false}).expect(200)
    await call('projects','get',token).expect(401)
    await call('companies/'+companyId,'put').send(company).expect(200)
    const {companyId:ignored,...profile}=customer
    await call('customers/'+customerId,'put').send({...profile,isActive:false}).expect(200)
    await call('auth/me','get',token).expect(401)
  })
})
