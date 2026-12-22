import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import {User,Company} from '../models/accounts.js'
import {Department,Project} from '../models/directory.js'

test('Ticket and conversation lifecycle',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  const {connect}=await import('../config/db.js')
  const {issue}=await import('../middleware/auth.js')
  const app=(await import('../app.js')).default
  const api=request(app)
  app.locals.store={presence:async ids=>Object.fromEntries(ids.map(id=>[id,'Available'])),invalidate(){}}
  t.after(async()=>{
    if(mongoose.connection.name===db) await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await connect()
  const company=async key=>Company.create({key,companyName:key,isActive:true})
  const a=await company('alpha'), b=await company('beta')
  const project=await Project.create({projectName:'Hardware',companyId:a.id,status:'Active'})
  const category='PCB Design and Hardware'
  const dept=await Department.create({name:'Hardware',categories:[category],issueTypes:['Validation']})
  const account=(name,role,companyId,departmentId)=>User.create({name,role,companyId,departmentId,password:randomUUID(),email:name+'@example.com',isActive:true})
  const customer=await account('buyer','CUSTOMER',a.id)
  await User.updateOne({_id:customer.id},{$set:{selectedProjectIds:[project.id]}})
  const other=await account('other','CUSTOMER',b.id)
  const admin=await account('admin','ADMIN')
  const first=await account('first','SUPPORT_AGENT',null,dept.id)
  const target=await Department.create({name:'Specialists'})
  const second=await account('second','SUPPORT_AGENT',null,target.id)
  const call=(user,path='',method='get')=>api[method]('/api/tickets'+path).set('Authorization','Bearer '+issue(user))
  await User.updateOne({_id:first.id},{availability:'Unavailable'})
  const payload={subject:'Board error',description:'Voltage mismatch',category,projectId:project.id,issueType:'Validation',priority:'High'}
  await call(other,'','post').send(payload).expect(403)
  await call(admin,'','post').send(payload).expect(403)
  const {body}=await call(customer,'','post').field(payload).attach('files',Buffer.from('voltage'),'measurements.txt').expect(201)
  const path='/'+body._id
  await t.test('Ticket file metadata and authorized download',async()=>{
    const details=(await call(customer,path).expect(200)).body
    assert.equal(details.attachments[0].originalName,'measurements.txt')
    assert.ok(!details.attachments[0].content)
    const file=path+'/attachments/'+details.attachments[0]._id
    assert.equal((await call(customer,file).expect(200)).body.toString(),'voltage')
    await call(other,file).expect(404)
    await call(second,file).expect(404)
    await call(customer,'','post').field(payload).attach('files',Buffer.alloc(5242881),'big.txt').expect(413)
  })
  let version=0
  const change=async(user,action,data,code=200)=>{
    const result=await call(user,path+'/'+action,'patch').send({version,...data}).expect(code)
    if(code===200) assert.equal(result.body.version,++version)
  }
  await t.test('Tenant isolation, department visibility and filtered queue',async()=>{
    await call(other,path).expect(404)
    await call(other,path+'/history').expect(404)
    await call(second,path).expect(404)
    await call(first,path).expect(200)
    assert.equal((await call(other)).body.total,0)
    assert.equal((await call(first,'?search=Board&status=OPEN')).body.total,1)
    await change(customer,'priority',{priority:'Critical'},403)
  })
  await t.test('One concurrent change succeeds, stale writes return 409',async()=>{
    const results=await Promise.all(['Low','Medium'].map(priority=>call(admin,path+'/priority','patch').send({version,priority})))
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
    version++
    await call(admin,path+'/assign','patch').send({version:0,agentId:first.id}).expect(409)
  })
  await t.test('Assignment and mandatory reassignment reason',async()=>{
    await User.updateOne({_id:first.id},{availability:'Available'})
    await change(admin,'assign',{agentId:customer.id},422)
    await change(admin,'assign',{agentId:first.id})
    await change(admin,'reassign',{agentId:second.id},400)
    await change(admin,'reassign',{agentId:second.id,departmentId:target.id,reason:'Specialist rotation'})
    await call(first,path).expect(404)
    assert.equal((await call(admin,path)).body.assignments.length,2)
    assert.ok(!(await call(customer,path)).text.includes('Specialist rotation'))
  })
  await t.test('Public uploads, private notes, access controls and first response',async()=>{
    const messages=path+'/comments'
    await call(customer,messages,'post').send({message:'  '}).expect(400)
    await call(customer,messages,'post').send({message:'Spoof',visibility:'INTERNAL'}).expect(403)
    await call(customer,messages,'post').field('message','Test').attach('files',Buffer.from('invalid'),'fake.pdf').expect(400)
    await call(other,messages).expect(404)
    await call(first,messages).expect(404)
    const note=await call(second,messages,'post').field('message','Private memo').field('visibility','INTERNAL')
      .attach('files',Buffer.from('private log'),'internal.txt').expect(201)
    const file=path+'/attachments/'+note.body.attachments[0]._id
    await call(customer,file).expect(404)
    await call(other,file).expect(404)
    await call(admin,file).expect(200)
    await call(customer,messages+'?visibility=INTERNAL').expect(403)
    assert.equal((await call(customer,messages)).body.items.length,0)
    assert.equal((await call(admin,messages+'?visibility=INTERNAL')).body.items[0].message,'Private memo')
    assert.ok(!(await call(customer,path)).body.firstResponseAt)
    const reply=await call(second,messages,'post').field('message','Test results').attach('files',Buffer.from('public'),'results.txt').expect(201)
    const download=path+'/attachments/'+reply.body.attachments[0]._id
    assert.equal((await call(customer,download).expect(200)).body.toString(),'public')
    await call(other,download).expect(404)
    await call(customer,messages,'post').send({message:'Thanks'}).expect(201)
    assert.equal((await call(customer,messages)).body.items.length,2)
    assert.ok((await call(customer,path)).body.firstResponseAt)
    await call(customer,path+'/feedback','post').send({rating:5}).expect(422)
  })
  await t.test('Resolution privacy, confirmation and reopening policy',async()=>{
    const status=status=>change(second,'status',{status})
    await change(second,'status',{status:'RESOLVED'},422)
    await status('IN_PROGRESS')
    await status('WAITING_FOR_CUSTOMER')
    await status('IN_PROGRESS')
    const resolution={rootCause:'Internal finding',steps:'Tested',summary:'Board fixed'}
    await change(second,'resolve',resolution)
    const withoutEvidence=await call(customer,path)
    assert.equal(withoutEvidence.body.status,'RESOLVED')
    assert.ok(!withoutEvidence.text.includes('Internal finding'))
    await change(customer,'reopen',{reason:'Still broken'})
    await status('IN_PROGRESS')
    await call(second,path+'/resolve','patch').field({...resolution,version:String(version)}).attach('files',Buffer.from('evidence'),'test.txt').expect(200)
    version++
    const details=await call(customer,path)
    assert.ok(!details.text.includes('Internal finding'))
    const evidence=path+'/attachments/'+details.body.attachments.at(-1)._id
    await call(customer,evidence).expect(200)
    await call(other,evidence).expect(404)
    await change(customer,'status',{status:'CLOSED'})
    await call(customer,path+'/feedback','post').send({rating:5,comment:'Solved'}).expect(201)
    await call(customer,path+'/feedback','post').send({rating:4}).expect(409)
    const adminFeedback=await api.get('/api/feedback').set('Authorization','Bearer '+issue(admin)).expect(200)
    assert.equal(adminFeedback.body.total,1)
    assert.equal(adminFeedback.body.items[0].customerId.name,'buyer')
    assert.equal(adminFeedback.body.items[0].rating,5)
    assert.equal(adminFeedback.body.items[0].ticketId.ticketNumber,body.ticketNumber)
    await api.get('/api/feedback').set('Authorization','Bearer '+issue(customer)).expect(403)
    await call(customer,path+'/comments','post').send({message:'Closed'}).expect(422)
    await change(customer,'reopen',{reason:'Again'},403)
    await change(admin,'reopen',{reason:'Exception approved'})
    const history=(await call(admin,path+'/history')).body
    assert.equal(history.at(-1).oldValue,'CLOSED')
    assert.equal(history.at(-1).newValue,'REOPENED')
    assert.equal(history.at(-1).performedBy,admin.id)
    assert.equal(history.at(-1).version,version)
  })
  await t.test('Customers must select an assigned project ID for every new ticket',async()=>{
    const {projectId,...issue}=payload
    await call(customer,'','post').send(issue).expect(403)
    await call(customer,'','post').send({...issue,projectName:'   '}).expect(400)
    const linked=(await call(customer,'','post').send({...issue,projectId}).expect(201)).body
    assert.equal(linked.projectId,projectId)
    await call(other,'','post').send({...issue,projectId}).expect(403)
    await call(customer,'','post').send({...issue,projectName:project.projectName}).expect(403)
  })
})


