import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

import mongoose from 'mongoose'
import request from 'supertest'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcrypt'
import { User,Company } from '../models/accounts.js'

test('Phase 1 integration',async t=>{
  const db = 'caliber_test_'+randomBytes(12).toString('hex')
  t.after(async()=>{if (mongoose.connection.name===db) await mongoose.connection.dropDatabase();await mongoose.disconnect()})
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomBytes(48).toString('hex')
  const {connect}=await import('../config/db.js')
  const {default:app}=await import('../app.js')
  await connect()
  const api=request(app)
  await t.test('Browser protections and restricted origin',async()=>{
    const {env}=await import('../config/env.js')
    await api.get('/api/health').set('Origin',env.CLIENT_ORIGIN)
      .expect('Access-Control-Allow-Credentials','true')
      .expect('Access-Control-Allow-Origin',env.CLIENT_ORIGIN)
      .expect('Cache-Control','no-store').expect('X-Content-Type-Options','nosniff')
      .expect('Content-Security-Policy',/default-src/).expect(200)
    const foreign=await api.get('/api/health').set('Origin','https://outside.invalid')
    assert.notEqual(foreign.headers['access-control-allow-origin'],'https://outside.invalid')
    assert.notEqual(foreign.headers['access-control-allow-origin'],'*')
    assert.equal(foreign.headers['x-powered-by'],undefined)
  })
  await t.test('Invalid and oversized requests return uncached errors',async()=>{
    await api.post('/api/auth/login').type('json').send('{')
      .expect('Cache-Control','no-store').expect(400,{message:'Invalid JSON'})
    await api.post('/api/auth/login').send({message:'a'.repeat(41000)})
      .expect('Cache-Control','no-store').expect(413)
    await api.get('/api/auth/me?unexpected=1').expect(400)
  })
  const post=(path,data)=>api.post('/api/auth/'+path).send(data)
  const get=(path,token)=>api.get('/api/auth/'+path).set('Authorization','Bearer '+token)
  const getCookie=(path,cookie)=>api.get('/api/auth/'+path).set('Cookie',cookie)
  const password=randomBytes(16).toString('hex')
  const creds={email:'case@example.com',password}
  const data={...creds,confirmPassword:password,name:'Case Test',designation:'PCB Engineer',companyName:'Acme Test',phone:'1234567890',
    companyEmail:'hello@acme.test',companyWebsite:'https://acme.test',industry:'Electronics',companySize:'51-200',companyAddress:'1 Circuit Road'}
  await t.test('MongoDB readiness, strict registration and pending accounts',async()=>{
    await api.get('/api/health').expect(200,{ready:true})
    await post('register',{...data,role:'ADMIN'}).expect(400)
    await post('register',{...data,confirmPassword:'bad'}).expect(400)
    await post('register',data).expect(201)
    await post('register',{...data,email:'other@example.com',password:'short',confirmPassword:'short',companyName:' ACME  test '}).expect(201)
    await post('register',{...data,companyName:'Another'}).expect(409)
    assert.equal(await Company.countDocuments(),1)
    assert.equal(await User.countDocuments({role:'CUSTOMER'}),2)
    assert.equal(await User.distinct('companyId',{role:'CUSTOMER'}).then(ids=>ids.length),1)
    await post('login',creds).expect(403)
  })
  const user=await User.findOne().select('+password')
  assert.equal(user.role,'CUSTOMER')
  assert.equal(user.approvalStatus,'PENDING')
  assert.equal(user.isActive,false)
  assert.equal(user.phone,'1234567890')
  assert.equal(user.designation,'PCB Engineer')
  const registeredCompany=await Company.findById(user.companyId)
  assert.equal(registeredCompany.contactEmail,'hello@acme.test')
  assert.equal(registeredCompany.website,'https://acme.test')
  assert.equal(registeredCompany.industry,'Electronics')
  assert.equal(registeredCompany.companySize,'51-200')
  assert.equal(registeredCompany.address,'1 Circuit Road')
  assert.ok(await bcrypt.compare(password,user.password))
  await post('login',creds).expect(403,{message:'Your registration is awaiting admin approval.'})
  const {issue}=await import('../middleware/auth.js')
  const adminToken=issue(await User.create({name:'Workflow Admin',email:'workflow-admin@example.com',password:await bcrypt.hash(password,12),role:'ADMIN',isActive:true}))
  const requestDetails=await api.get('/api/customers/requests/'+user.id).set('Authorization','Bearer '+adminToken).expect(200)
  assert.equal(requestDetails.body.name,'Case Test')
  assert.equal(requestDetails.body.designation,'PCB Engineer')
  assert.equal(requestDetails.body.companyId.contactEmail,'hello@acme.test')
  assert.equal(requestDetails.body.companyId.website,'https://acme.test')
  await api.patch('/api/customers/'+user.id+'/approval').set('Authorization','Bearer '+adminToken).send({action:'APPROVE'}).expect(200)
  await t.test('Login, JWT verification, expiry and safe profile',async()=>{
    await post('login',{...creds,password:password+'x'}).expect(401)
    const response=await post('login',creds).expect(200)
    const {body}=response
    assert.ok(!('token' in body))
    assert.ok(!('password' in body.user))
    const cookie=response.headers['set-cookie'].find(value=>value.startsWith('caliberconnect_session='))
    assert.ok(cookie)
    assert.match(cookie,/HttpOnly/i)
    assert.match(cookie,/SameSite=Lax/i)
    assert.match(cookie,/Path=\//i)
    const token=decodeURIComponent(cookie.split(';')[0].slice('caliberconnect_session='.length))
    const claims=jwt.verify(token,process.env.JWT_SECRET)
    assert.equal(claims.exp-claims.iat,3600)
    await api.get('/api/auth/me').expect(401)
    await getCookie('me','caliberconnect_session='+token+'x').expect(401)
    await getCookie('me','caliberconnect_session='+jwt.sign({...claims,exp:1},process.env.JWT_SECRET)).expect(401)
    await getCookie('me',cookie.split(';')[0]).expect(200,body.user)
    await User.updateOne({_id:user.id},{isActive:false})
    await getCookie('me',cookie.split(';')[0]).expect(401)
    await User.updateOne({_id:user.id},{isActive:true})
  })
  const roles=['CUSTOMER','SUPPORT_AGENT','ADMIN']
  for(const role of roles) await t.test(role+' authorization and logout',async()=>{
    const email=role.toLowerCase()+'@example.com'
    if(role!=='CUSTOMER') await User.create({name:role,role,email,password:user.password,isActive:true})
    const response=await post('login',role==='CUSTOMER'?creds:{email,password}).expect(200)
    const cookie=response.headers['set-cookie'].find(value=>value.startsWith('caliberconnect_session='))
    for(const target of roles) await getCookie('workspace/'+target,cookie.split(';')[0]).expect(target===role?200:403)
    const logout=await api.post('/api/auth/logout').set('Cookie',cookie.split(';')[0]).expect(200)
    assert.match(logout.headers['set-cookie'].join(';'),/caliberconnect_session=;/)
    await getCookie('me',cookie.split(';')[0]).expect(401)
  })
  await t.test('Rejection and suspension block login and existing sessions',async()=>{
    const rejected={...data,email:'rejected@example.com',companyName:'Rejected Company'}
    await post('register',rejected).expect(201)
    const rejectedUser=await User.findOne({email:rejected.email})
    await api.patch('/api/customers/'+rejectedUser.id+'/approval').set('Authorization','Bearer '+adminToken)
      .send({action:'REJECT',reason:'Registration details could not be verified.'}).expect(200)
    await post('login',{email:rejected.email,password}).expect(403,{message:'Your registration was rejected. Please contact the administrator.'})
    const rejectedHistory=(await User.findById(rejectedUser.id)).approvalHistory.at(-1)
    assert.equal(rejectedHistory.adminId.toString(),(await User.findOne({email:'workflow-admin@example.com'})).id)
    assert.equal(rejectedHistory.reason,'Registration details could not be verified.')
    assert.ok(rejectedHistory.date instanceof Date)
    const rejectedList=await api.get('/api/customers/requests?status=REJECTED').set('Authorization','Bearer '+adminToken).expect(200)
    assert.ok(rejectedList.body.items.some(item=>item._id===rejectedUser.id))
    assert.equal(rejectedList.body.summary.rejected,1)
    assert.equal((await api.get('/api/customers').set('Authorization','Bearer '+adminToken).expect(200)).body.items.some(item=>item._id===rejectedUser.id),false)
    const customerLogin=await post('login',creds).expect(200)
    const customerCookie=customerLogin.headers['set-cookie'].find(value=>value.startsWith('caliberconnect_session=')).split(';')[0]
    await api.get('/api/customers/requests').set('Cookie',customerCookie).expect(403)

    const suspended={...data,email:'suspended@example.com',companyName:'Suspended Company'}
    await post('register',suspended).expect(201)
    const suspendedUser=await User.findOne({email:suspended.email})
    const adminHeader={Authorization:'Bearer '+adminToken}
    await api.patch('/api/customers/'+suspendedUser.id+'/approval').set(adminHeader).send({action:'APPROVE'}).expect(200)
    const suspendedLogin=await post('login',{email:suspended.email,password}).expect(200)
    const suspendedCookie=suspendedLogin.headers['set-cookie'].find(value=>value.startsWith('caliberconnect_session=')).split(';')[0]
    await api.patch('/api/customers/'+suspendedUser.id+'/approval').set(adminHeader).send({action:'SUSPEND',reason:'Account review'}).expect(200)
    await post('login',{email:suspended.email,password}).expect(403,{message:'Your account has been suspended. Please contact the administrator.'})
    await getCookie('me',suspendedCookie).expect(401)
    await api.patch('/api/customers/'+suspendedUser.id+'/approval').set(adminHeader).send({action:'REACTIVATE'}).expect(200)
    await post('login',{email:suspended.email,password}).expect(200)
  })
})

