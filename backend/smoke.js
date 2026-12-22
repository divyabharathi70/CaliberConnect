import assert from 'node:assert/strict'
import {demoAgentEmails} from './services/demoAgents.js'
import {env} from './config/env.js'
const api='http://127.0.0.1:'+env.PORT+'/api/auth/'
const password=process.env.SEED_PASSWORD
assert.ok(password,'Set SEED_PASSWORD first')
for(const [email,role] of [['admin@caliberconnect.test','ADMIN'],['customer@caliberconnect.test','CUSTOMER'],...demoAgentEmails.map(email=>[email,'SUPPORT_AGENT'])]){
  const response=await fetch(api+'login',{
    method:'POST',headers:{'Content-Type':'application/json',Origin:env.CLIENT_ORIGIN},
    body:JSON.stringify({email,password})
  })
  assert.equal(response.status,200)
  assert.equal(response.headers.get('access-control-allow-origin'),env.CLIENT_ORIGIN)
  const {token}=await response.json()
  const headers={Authorization:'Bearer '+token}
  const me=await fetch(api+'me',{headers})
  assert.equal((await me.json()).role,role)
  assert.equal((await fetch(api+'workspace/'+role,{headers})).status,200)
  for (const path of ['companies','customers','agents','departments','projects']){
    const list=await fetch(new URL('../'+path+'?limit=1',api),{headers})
    const allowed=role==='ADMIN'||path==='projects'
    assert.equal(list.status,allowed?200:403)
    if(allowed) assert.ok(Array.isArray((await list.json()).items))
  }
  assert.equal((await fetch(api+'logout',{method:'POST',headers})).status,200)
  assert.equal((await fetch(api+'me',{headers})).status,401)
  console.log(role,'live login, workspace, logout OK')
}

