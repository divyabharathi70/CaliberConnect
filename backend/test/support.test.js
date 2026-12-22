import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import request from 'supertest'
import mongoose from 'mongoose'

test('Support operations',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  process.env.SMTP_URL=''
  const {connect}=await import('../config/db.js')
  const {env}=await import('../config/env.js')
  assert.equal(env.MONGODB_URI,process.env.MONGODB_URI)
  const {User,Company}=await import('../models/accounts.js')
  const {Project}=await import('../models/directory.js')
  const {Ticket}=await import('../models/ticket.js')
  const {Notification}=await import('../models/notification.js')
  const {processor}=await import('../workers/notifications.js')
  const {scan}=await import('../services/sla.js')
  const {issue}=await import('../middleware/auth.js')
  const app=(await import('../app.js')).default
  t.after(async()=>{
    if(mongoose.connection.name===db)await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await connect()
  const api=request(app)
  async function make(name,role){
    const company=await Company.create({key:name,companyName:name,isActive:true})
    return User.create({name,role,email:name+'@example.com',companyId:company.id,isActive:true,password:randomUUID()})
  }
  const admin=await make('Admin','ADMIN'),agent=await make('Agent','SUPPORT_AGENT')
  const {Department}=await import('../models/directory.js')
  agent.departmentId=(await Department.create({name:'Engineering'})).id
  await agent.save()
  app.locals.store={presence:async()=>({[agent.id]:'Available'}),invalidate(){},cached:async(g,k,t,load)=>({data:await load(),source:'BYPASS'})}
  const a=await make('Alpha','CUSTOMER'),b=await make('Beta','CUSTOMER')
  const projectA=await Project.create({projectName:'Board validation',companyId:a.companyId,status:'ACTIVE'})
  const projectB=await Project.create({projectName:'Board validation',companyId:b.companyId,status:'ACTIVE'})
  await User.updateOne({_id:a.id},{$set:{selectedProjectIds:[projectA.id]}})
  await User.updateOne({_id:b.id},{$set:{selectedProjectIds:[projectB.id]}})
  const call=(user,path,method='get',body)=>api[method]('/api/'+path).set('Authorization','Bearer '+issue(user)).send(body)
  const category='PCB Design and Hardware'
  const policy={priority:'High',response:20,resolution:60}
  await call(agent,'sla/settings','put',policy).expect(403)
  await call(admin,'sla/settings','put',policy).expect(200)
  const create=async user=>(await call(user,'tickets','post',{category,subject:'Test board',description:'Voltage',issueType:'Power',priority:'High',projectId:user.id===a.id?projectA.id:projectB.id}).expect(201)).body._id
  const first=await create(a),second=await create(b)
  await call(admin,'tickets/'+first+'/assign','patch',{agentId:agent.id,version:0}).expect(200)
  await t.test('Incident linking, visibility and resolution',async()=>{
    await call(a,'incidents').expect(403)
    const title='Voltage issue'
    await call(agent,'incidents','post',{title,tickets:[first,second]}).expect(404)
    const {body}=await call(agent,'incidents','post',{title,tickets:[first]}).expect(201)
    assert.equal((await call(agent,'incidents')).body.total,1)
    await call(admin,'incidents/'+body._id,'patch',{tickets:[second],version:0}).expect(200)
    assert.equal((await call(agent,'incidents')).body.total,0)
    await call(agent,'incidents/'+body._id,'patch',{message:'unauthorized',version:1}).expect(404)
    await call(admin,'incidents/'+body._id,'patch',{message:'Fixed',resolve:true,version:1}).expect(200)
    assert.ok((await call(admin,'incidents')).body.items[0].resolvedAt)
  })
  await t.test('Knowledge drafts, search, editing and unpublishing',async()=>{
    const article={title:'Board test',category,content:'Check the diagram',commonSymptoms:'Intermittent resets',
      possibleRootCauses:'Loose power connector',link:'https://example.org/help',published:false}
    await call(a,'knowledge','post',article).expect(403)
    await call(admin,'knowledge','post',{...article,link:'javascript:alert(1)'}).expect(400)
    const otherDraft=(await call(admin,'knowledge','post',{...article,title:'Other draft'}).expect(201)).body
    const {body}=await call(agent,'knowledge','post',article).expect(201)
    const url='knowledge/'+body._id
    assert.equal((await call(agent,'knowledge?search=resets')).body.total,1)
    await call(agent,'knowledge/'+otherDraft._id,'put',article).expect(404)
    await call(agent,url,'put',article).expect(200)
    await call(a,url).expect(404)
    await call(agent,url,'put',{...article,published:true}).expect(200)
    const articles=(await call(a,'knowledge?search=connector').expect(200)).body.items
    assert.equal(articles.length,1)
    assert.equal(articles[0].commonSymptoms,article.commonSymptoms)
    assert.equal(articles[0].possibleRootCauses,article.possibleRootCauses)
    await call(agent,url,'put',article).expect(200)
    await call(a,url).expect(404)
    const published=(await call(agent,'knowledge','post',{...article,published:true}).expect(201)).body
    await call(a,'knowledge/'+published._id).expect(200)
    const team=String(agent.departmentId)
    const teamArticles=(await call(a,'knowledge?department='+team).expect(200)).body.items
    assert.deepEqual(teamArticles.map(item=>item._id),[published._id])
    assert.equal(teamArticles[0].department.name,'Engineering')
    await call(admin,'knowledge/'+otherDraft._id,'put',{...article,published:true}).expect(200)
    const general=(await call(a,'knowledge?department=general').expect(200)).body.items
    assert.deepEqual(general.map(item=>item._id),[otherDraft._id])
  })
  await t.test('SLA checks are atomic, deduplicated and staff-only',async()=>{
    const ticket=await Ticket.findById(first)
    const due=+ticket.responseDeadline
    assert.equal(+ticket.resolutionDeadline-due,40*60000)
    await Ticket.updateOne({_id:second},{firstResponseAt:new Date(),resolutionDeadline:null})
    await Promise.all([scan(app,due-1000),scan(app,due-1000)])
    await scan(app,due+1)
    await scan(app,due+2)
    const result=await Ticket.findById(first)
    assert.equal(result.slaEvents.length,2,JSON.stringify(result.slaEvents))
    const late=result.pending.find(e=>e.type==='responseLate')
    await processor()(late)
    assert.equal(await Notification.countDocuments(),2)
    assert.equal(await Notification.countDocuments({userId:a.id}),0)
    await call(a,'sla').expect(403)
    assert.equal((await call(agent,'sla?filter=escalated')).body.total,1)
    await scan(app,due+41*60000)
    assert.ok((await Ticket.findById(first)).pending.some(e=>e.type==='resolutionLate'))
  })
  await t.test('Role-scoped reports and SLA denominators',async()=>{
    const all=await call(admin,'overview').expect(200)
    assert.equal(all.body.total,2)
    assert.equal(all.body.compliance,100)
    assert.equal(all.body.workload[0].value,1)
    const customer=await call(a,'overview').expect(200)
    assert.equal(customer.body.total,1)
    assert.ok(!customer.body.workload)
    assert.equal((await call(agent,'overview')).body.total,1)
  })
})

