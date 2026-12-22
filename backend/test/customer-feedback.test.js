import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import bcrypt from 'bcrypt'

test('Customer feedback conversations and customer/agent profiles',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  const {connect}=await import('../config/db.js')
  const {issue}=await import('../middleware/auth.js')
  const {User,Company}=await import('../models/accounts.js')
  const {CustomerFeedback}=await import('../models/conversation.js')
  const {Notification}=await import('../models/notification.js')
  const app=(await import('../app.js')).default
  const notified=[]
  app.locals.live={notify(userId,item){notified.push({userId:String(userId),item})},directoryChanged(){},revoke(){}}
  t.after(async()=>{if(mongoose.connection.name===db)await mongoose.connection.dropDatabase();await mongoose.disconnect()})
  await connect()
  const company=await Company.create({companyName:'Feedback Co',key:'feedback-co',isActive:true})
  const passwordHash=await bcrypt.hash('customer-password',4)
  const make=(name,role,props={})=>User.create({name,email:name+'@example.test',password:passwordHash,role,isActive:true,...props})
  const admin=await make('admin','ADMIN')
  const customer=await make('customer','CUSTOMER',{companyId:company.id,approvalStatus:'APPROVED',phone:'111',designation:'Designer'})
  const other=await make('other','CUSTOMER',{companyId:company.id,approvalStatus:'APPROVED'})
  const agent=await make('agent','SUPPORT_AGENT',{departmentId:new mongoose.Types.ObjectId(),employeeId:'AG-100'})
  const call=(user,path,method='get')=>request(app)[method]('/api/'+path).set('Authorization','Bearer '+issue(user))
  let feedback
  await t.test('Customer submission, ownership, admin reply and customer response',async()=>{
    feedback=(await call(customer,'customer-feedback','post').field('subject','Portal feedback').field('category','Product Experience')
      .field('description','The customer portal is useful and I have one suggestion.').field('rating','4')
      .attach('files',Buffer.from('A supporting note'),'note.txt').expect(201)).body
    assert.equal(feedback.customerId._id,String(customer.id))
    assert.equal(feedback.attachments.length,1)
    await call(customer,'customer-feedback/'+feedback._id+'/attachments/'+feedback.attachments[0]._id).expect(200)
    await call(other,'customer-feedback/'+feedback._id+'/attachments/'+feedback.attachments[0]._id).expect(404)
    await call(customer,'customer-feedback','post').send({subject:'Impersonation try',category:'General Feedback',description:'I am trying to impersonate another customer.',rating:3,customerId:other.id}).expect(400)
    assert.equal((await call(admin,'customer-feedback?status=NEW').expect(200)).body.total,1)
    assert.equal((await call(admin,'customer-feedback?search=Feedback%20Co').expect(200)).body.total,1)
    await call(other,'customer-feedback/'+feedback._id).expect(404)
    await call(agent,'customer-feedback').expect(403)
    assert.ok((await call(admin,'notifications').expect(200)).body.items.some(item=>String(item.feedbackId)===feedback._id))
    await call(admin,'customer-feedback/'+feedback._id+'/messages','post').send({message:'Thanks for sharing this with us.'}).expect(201)
    let detail=(await call(customer,'customer-feedback/'+feedback._id).expect(200)).body
    assert.equal(detail.messages[0].senderRole,'ADMIN')
    assert.equal(detail.status,'REPLIED')
    assert.ok((await call(customer,'notifications').expect(200)).body.items.some(item=>String(item.feedbackId)===feedback._id))
    await call(customer,'customer-feedback/'+feedback._id+'/messages','post').send({message:'Thank you for the response.'}).expect(201)
    detail=(await call(customer,'customer-feedback/'+feedback._id).expect(200)).body
    assert.equal(detail.messages.length,2)
    assert.equal(detail.messages[1].senderRole,'CUSTOMER')
    assert.equal(detail.status,'IN_REVIEW')
    await call(admin,'customer-feedback/'+feedback._id+'/status','patch').send({status:'RESOLVED'}).expect(200)
    await call(customer,'customer-feedback/'+feedback._id+'/messages','post').send({message:'A late reply'}).expect(409)
    await call(admin,'customer-feedback/'+feedback._id+'/status','patch').send({status:'IN_REVIEW'}).expect(200)
    assert.ok(await Notification.exists({userId:customer._id,feedbackId:feedback._id}))
    assert.ok(notified.length>=3)
    assert.equal(await CustomerFeedback.countDocuments({customerId:other._id}),0)
  })
  await t.test('Customer and agent profile edit fields, password check and image upload',async()=>{
    const profile=(await call(customer,'profile').expect(200)).body
    assert.equal(profile.company.companyName,'Feedback Co')
    await call(customer,'profile','patch').send({name:'Changed Customer',phone:'222',designation:'Manager',role:'ADMIN'}).expect(400)
    await call(customer,'profile','patch').send({name:'Changed Customer',phone:'222',designation:'Manager'}).expect(200)
    await call(customer,'profile/password','post').send({currentPassword:'wrong',newPassword:'new-customer-password'}).expect(400)
    await call(customer,'profile/password','post').send({currentPassword:'customer-password',newPassword:'new-customer-password'}).expect(200)
    await call(customer,'profile/avatar','put').attach('file',Buffer.from([0xff,0xd8,0xff,0xd9]),{filename:'photo.jpg',contentType:'image/jpeg'}).expect(200)
    await call(customer,'profile/avatar').expect(200)
    const agentProfile=(await call(agent,'profile').expect(200)).body
    assert.equal(agentProfile.employeeId,'AG-100')
    await call(agent,'profile','patch').send({name:'Changed Agent',phone:'333',designation:'Analyst',departmentId:new mongoose.Types.ObjectId().toString()}).expect(400)
    await call(agent,'profile','patch').send({name:'Changed Agent',phone:'333',designation:'Analyst'}).expect(200)
    assert.equal(agentProfile.role,'SUPPORT_AGENT')
  })
})
