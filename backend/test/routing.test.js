import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import request from 'supertest'
import mongoose from 'mongoose'

test('Department routing',async t=>{
  const db='caliber_test_'+randomUUID()
  process.env.MONGODB_URI='mongodb://127.0.0.1:27017/'+db
  process.env.JWT_SECRET=randomUUID()+randomUUID()
  process.env.SMTP_URL=''
  const {connect}=await import('../config/db.js')
  const {User,Company}=await import('../models/accounts.js')
  const {Project}=await import('../models/directory.js')
  const {Ticket}=await import('../models/ticket.js')
  const {Notification}=await import('../models/notification.js')
  const {processor}=await import('../workers/notifications.js')
  const {issue}=await import('../middleware/auth.js')
  const app=(await import('../app.js')).default
  t.after(async()=>{
    if(mongoose.connection.name===db)await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await connect()
  const company=await Company.create({key:'buyer',companyName:'Buyer',isActive:true})
  const make=(name,role,departmentId)=>User.create({name,role,departmentId,email:name+'@example.com',
    companyId:company.id,password:randomUUID(),isActive:true,workloadLimit:2})
  const admin=await make('admin','ADMIN'),buyer=await make('buyer','CUSTOMER')
  const project=await Project.create({projectName:'Board validation',companyId:company.id,status:'ACTIVE'})
  await User.updateOne({_id:buyer.id},{$set:{selectedProjectIds:[project.id]}})
  const api=request(app)
  const call=(user,path,method='get',body)=>api[method]('/api/'+path).set('Authorization','Bearer '+issue(user)).send(body)
  const pcb={category:'Hardware Engineering',issueType:'PCB Validation Failure',subject:'Test board',description:'Failed validation',priority:'High',projectId:project.id}
  const integration={...pcb,category:'API & Integration',issueType:'API Integration Failure'}
  const config=p=>({name:p.category,categories:[p.category],issueTypes:[p.issueType],isActive:true})
  const team=async p=>(await call(admin,'departments','post',config(p)).expect(201)).body.id
  const hw=await team(pcb),web=await team(integration)
  const a=await make('a','SUPPORT_AGENT',hw),b=await make('b','SUPPORT_AGENT',hw),c=await make('c','SUPPORT_AGENT',web)
  const states={[a.id]:'Available',[b.id]:'Available',[c.id]:'Available'}
  app.locals.store={presence:async()=>states,routingPresence:async()=>states,invalidate(){},
    cached:async(g,k,s,load)=>({data:await load(),source:'BYPASS'})}
  const create=async data=>(await call(buyer,'tickets','post',data).expect(201)).body
  let first
  await t.test('Exact mapping, authorization and simultaneous least-load decisions',async()=>{
    await call(buyer,'departments','post',config(pcb)).expect(403)
    await call(admin,'departments','post',{...config(pcb),name:'Duplicate'}).expect(409)
    await call(buyer,'tickets','post',{...pcb,departmentId:web}).expect(400)
    await call(buyer,'tickets','post',{...pcb,assignedAgentId:c.id}).expect(400)
    const pair=await Promise.all([create(pcb),create(pcb)])
    assert.deepEqual(new Set(pair.map(v=>v.assignedAgentId)),new Set([a.id,b.id]))
    for(const ticket of pair){
      assert.equal(ticket.departmentId,hw)
      assert.equal(ticket.status,'ASSIGNED')
      assert.equal((await Ticket.findById(ticket._id)).assignments.length,1)
    }
    first=pair.find(v=>v.assignedAgentId===a.id)
    const apiTicket=await create(integration)
    assert.equal(apiTicket.departmentId,web)
    assert.equal(apiTicket.assignedAgentId,c.id)
  })
  await t.test('Fallback queue, availability, inactive departments and admin notification',async()=>{
    await User.updateOne({_id:a.id},{availability:'Busy'})
    await User.updateOne({_id:b.id},{onLeave:true})
    const waiting=await create(pcb)
    assert.equal(waiting.status,'OPEN')
    assert.equal(waiting.departmentId,hw)
    const unmapped=await create({...pcb,issueType:'Unknown'})
    assert.ok(!unmapped.departmentId)
    const event=(await Ticket.findById(unmapped._id)).pending[0]
    assert.equal(event.type,'missingRoute')
    await processor()(event)
    assert.ok(await Notification.exists({userId:admin.id,eventId:event.eventId}))
    assert.equal((await call(admin,'tickets?unassigned=true&departmentId='+hw)).body.total,1)
    await call(buyer,'tickets?unassigned=true').expect(403)
    await call(admin,'departments/'+hw,'put',{...config(pcb),isActive:false}).expect(200)
    assert.ok(!(await create(pcb)).departmentId)
    await call(admin,'departments/'+hw,'put',config(pcb)).expect(200)
    await User.updateOne({_id:b.id},{onLeave:false})
    await User.updateOne({_id:a.id},{availability:'Available'})
    assert.equal((await call(admin,'departments/'+hw)).body.ticketCount,3)
    assert.ok((await call(admin,'overview')).body.departments.some(d=>d.name===pcb.category&&d.total===3))
  })
  await t.test('Manual transfer, override, inactive staff, stale writes and audit history',async()=>{
    const path='tickets/'+first._id+'/reassign'
    const transfer={version:0,agentId:c.id,reason:'Escalated to integrations'}
    await call(buyer,path,'patch',transfer).expect(403)
    await call(a,path,'patch',transfer).expect(403)
    await call(admin,path,'patch',transfer).expect(422)
    await User.updateOne({_id:c.id},{isActive:false})
    await call(admin,path,'patch',{...transfer,departmentId:web}).expect(422)
    await User.updateOne({_id:c.id},{isActive:true})
    const {body}=await call(admin,path,'patch',{...transfer,departmentId:web}).expect(200)
    assert.equal(body.status,first.status)
    assert.equal(body.assignments[1].assignedBy,admin.id)
    assert.equal(body.assignments[1].reason,transfer.reason)
    assert.ok(body.assignments[1].timestamp)
    assert.equal((await call(a,'tickets?mine=true')).body.total,0)
    assert.equal((await call(c,'tickets?mine=true')).body.total,2)
    const event=(await Ticket.findById(first._id)).pending.at(-1)
    await processor()(event)
    assert.ok(await Notification.exists({userId:c.id,eventId:event.eventId}))
    assert.equal(body.assignments[0].assignmentType,'AUTOMATIC')
    assert.equal(body.assignments[1].previousDepartmentId,hw)
    assert.equal(body.assignments[1].newDepartmentId,web)
    assert.equal(body.assignments[1].previousAgentId,a.id)
    assert.equal(body.assignments[1].newAgentId,c.id)
    assert.equal(body.assignments[1].assignmentType,'MANUAL')
    await call(admin,path,'patch',transfer).expect(409)
    const manual={version:1,agentId:a.id,override:true,reason:'Hardware specialist'}
    const overridden=await call(admin,path,'patch',manual).expect(200)
    assert.equal(overridden.body.departmentId,web)
    assert.equal(overridden.body.assignments[2].override,true)
  })
  await t.test('Agent management, protected membership and lower workload',async()=>{
    const data={name:'Ana Kapoor',email:'ana@example.com',isActive:true,skills:[],departmentId:null,availability:'Unavailable'}
    const {body:{id}}=await call(admin,'agents','post',{...data,password:randomUUID()}).expect(201)
    const update=changes=>call(admin,'agents/'+id,'put',{...data,departmentId:hw,...changes})
    await update({}).expect(200)
    assert.equal((await call(admin,'departments/'+hw)).body.agentCount,3)
    assert.equal((await call(admin,'agents/'+a.id)).body.activeTickets,1)
    await update({availability:'Available'}).expect(200)
    const low=await create(pcb)
    assert.equal(low.assignedAgentId,id)
    await update({departmentId:null}).expect(409)
    await update({departmentId:web}).expect(409)
    await Ticket.updateOne({_id:low._id},{status:'RESOLVED'})
    const stats=(await call(admin,'agents/'+id)).body
    assert.equal(stats.activeTickets,0)
    assert.equal(stats.totalTickets,1)
    await update({departmentId:null}).expect(200)
    const row=(await call(admin,'overview')).body.departments.find(d=>d.name===pcb.category)
    assert.equal(row.agents,2)
    assert.equal(row.automatic,3)
    assert.equal(row.manual,0)
  })
  await t.test('Concurrent requests cannot exceed capacity',async()=>{
    const batch=await Promise.all([create(pcb),create(pcb),create(pcb)])
    assert.equal(batch.filter(v=>v.status==='OPEN').length,1)
    for(const user of [a,b])assert.equal(await Ticket.countDocuments({assignedAgentId:user.id}),2)
  })
  await t.test('Hardware loads 5, 2, 3 and 1 select B, then transfer to C',async()=>{
    await User.updateMany({departmentId:hw},{availability:'Busy'})
    const agents=[]
    for(const name of ['A','B','C','D']){
      const agent=await make('hardware'+name,'SUPPORT_AGENT',hw)
      agent.workloadLimit=10
      if(name==='D')agent.availability='Unavailable'
      await agent.save()
      agents.push(agent)
    }
    const [A,B,C,D]=agents
    const seed=(agent,status,assignments=[])=>Ticket.create({...pcb,companyId:company.id,customerId:buyer.id,
      departmentId:hw,ticketNumber:randomUUID(),assignedAgentId:agent.id,status,assignments})
    await seed(A,'ASSIGNED',[{newAgentId:B.id},{newAgentId:A.id}])
    for(const status of ['ASSIGNED','IN_PROGRESS','WAITING_FOR_CUSTOMER','REOPENED'])await seed(A,status)
    for(const status of ['IN_PROGRESS','REOPENED','RESOLVED','CLOSED','OPEN'])await seed(B,status)
    for(const status of ['ASSIGNED','WAITING_FOR_CUSTOMER','IN_PROGRESS'])await seed(C,status)
    await seed(D,'ASSIGNED')
    const loads=()=>Promise.all(agents.map(async agent=>(await call(admin,'agents/'+agent.id).expect(200)).body.activeTickets))
    assert.deepEqual(await loads(),[5,2,3,1])
    const ticket=await create(pcb)
    assert.equal(ticket.assignedAgentId,B.id)
    const notify=async(agent,type)=>{
      const saved=await Ticket.findById(ticket._id)
      const event=saved.pending.find(e=>e.type===type)
      await processor()(event)
      assert.ok(await Notification.exists({eventId:event.eventId,userId:agent.id}))
    }
    await notify(B,'autoAssigned')
    assert.deepEqual(await loads(),[5,3,3,1])
    const path='tickets/'+ticket._id+'/reassign'
    const body={agentId:C.id,version:0,reason:'Specialist required'}
    const result=await call(admin,path,'patch',body).expect(200)
    await call(admin,path,'patch',body).expect(409)
    assert.equal(result.body.assignments.length,2)
    assert.equal(result.body.assignments[1].assignedBy,admin.id)
    assert.equal(result.body.assignments[1].reason,body.reason)
    assert.equal(result.body.assignments[1].previousAgentId,B.id)
    await notify(C,'reassign')
    assert.deepEqual(await loads(),[5,2,4,1])
    await Ticket.updateMany({assignedAgentId:C.id,status:'IN_PROGRESS'},{status:'RESOLVED'})
    await Ticket.updateOne({_id:ticket._id},{status:'CLOSED'})
    assert.deepEqual(await loads(),[5,2,2,1])
    assert.equal((await create(pcb)).assignedAgentId,B.id)
  })
})
