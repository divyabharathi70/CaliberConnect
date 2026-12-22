import {createClient} from 'redis'
import {randomUUID} from 'node:crypto'
import {env} from './env.js'

// One API process owns socket sessions. Isolate restarts and test runs.
export function createStore(url=env.REDIS_URL){
  const prefix='caliber:'+randomUUID()+':'
  const redis=createClient({url,disableOfflineQueue:true,commandsQueueMaxLength:500,
    socket:{connectTimeout:2000,reconnectStrategy:attempt=>Math.min(5000,250*(attempt+1))}})
  redis.on('error',()=>{})
  const local=new Map()
  const generations=new Map()
  const key=id=>prefix+'presence:'+id
  const invalidate=group=>generations.set(group,(generations.get(group)||0)+1)

  async function attempt(fn){
    if(!redis.isReady)return
    let timer
    try{
      return await Promise.race([fn(),new Promise(resolve=>{timer=setTimeout(resolve,100)})])
    }catch{return undefined}
    finally{clearTimeout(timer)}
  }
  async function setPresence(id,status){
    if(status==='Offline'){
      local.delete(id)
      await attempt(()=>redis.del(key(id)))
    }else{
      local.set(id,status)
      await attempt(()=>redis.set(key(id),status,{EX:45}))
    }
  }
  function renew(){
    for(const [id,status] of local)void setPresence(id,status)
  }
  redis.on('ready',renew)
  const heartbeat=setInterval(renew,15000)
  heartbeat.unref()
  return {
    prefix,
    get ready(){return redis.isReady},
    start(){return redis.connect()},
    async stop(){
      clearInterval(heartbeat)
      if(local.size)await attempt(()=>redis.del([...local.keys()].map(key)))
      if(redis.isOpen)redis.destroy()
    },
    invalidate,setPresence,
    async routingPresence(ids){
      if(!ids.length)return {}
      const values=await attempt(()=>redis.mGet(ids.map(key)))
      return Object.fromEntries(ids.map((id,i)=>[id,values?.[i]===local.get(id)?values?.[i]||'Offline':'Offline']))
    },
    async presence(ids){
      if(!ids.length)return {}
      const values=await attempt(()=>redis.mGet(ids.map(key)))
      return Object.fromEntries(ids.map((id,i)=>[id,local.has(id)?(values?.[i]??local.get(id)):'Offline']))
    },
    async cached(group,identity,ttl,load){
      const name=prefix+group+':'+(generations.get(group)||0)+':'+identity
      const raw=await attempt(()=>redis.get(name))
      if(raw){
        try{return {data:JSON.parse(raw),source:'HIT'}}catch{/* Rebuild an invalid entry. */}
      }
      const data=await load()
      const stored=await attempt(()=>redis.set(name,JSON.stringify(data),{EX:ttl}))
      return {data,source:stored?'MISS':'BYPASS'}
    }
  }
}

export async function cached(req,res,group,identity,ttl,load){
  const store=req.app.locals.store
  if(!store)return load()
  const result=await store.cached(group,identity,ttl,load)
  res.set('X-Cache',result.source)
  return result.data
}

