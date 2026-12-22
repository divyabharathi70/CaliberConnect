import {useEffect,useState} from 'react'
import {api,errorText} from '../services/api'
import {useLive} from '../services/live'

type Prefetch={promise:Promise<unknown>,expires:number}
const prefetched=new Map<string,Prefetch>()

export function preloadResource<T>(path:string):Promise<T>{
  const cached=prefetched.get(path)
  if(cached&&cached.expires>Date.now())return cached.promise as Promise<T>
  if(cached)prefetched.delete(path)
  const promise=api.get<T>(path).then(response=>response.data).catch(error=>{
    const current=prefetched.get(path)
    if(current?.promise===promise)prefetched.delete(path)
    throw error
  })
  prefetched.set(path,{promise,expires:Date.now()+15000})
  return promise
}

function takePreload<T>(path:string):Promise<T>|undefined{
  const cached=prefetched.get(path)
  prefetched.delete(path)
  return cached&&cached.expires>Date.now()?cached.promise as Promise<T>:undefined
}

export function useResource<T>(path?:string,interval=0){
  const [data,set]=useState<T>()
  const [error,fail]=useState('')
  const [revision,bump]=useState(0)
  const reload=()=>bump(v=>v+1)
  function live(){if(interval)reload()}
  useLive('ticket:created',live)
  useLive('ticket:updated',live)
  useLive('message:new',live)
  useLive('notification:new',live)
  useLive('notification:read',live)
  useLive('project:accessChanged',live)
  useLive('queue:refresh',live)
  useLive('connect',live)
  useEffect(()=>{set(undefined)},[path])
  useEffect(()=>{
    if(!interval)return
    const timer=setInterval(reload,interval)
    return ()=>clearInterval(timer)
  },[interval])
  useEffect(()=>{
    if(!path)return
    const controller=new AbortController()
    const preloaded=takePreload<T>(path)
    const request=preloaded??api.get<T>(path,{signal:controller.signal}).then(r=>r.data)
    request
      .then(data=>{if(!controller.signal.aborted){set(data);fail('')}})
      .catch(e=>{if(!controller.signal.aborted){set(undefined);fail(errorText(e))}})
    return ()=>controller.abort()
  },[path,revision])
  return {data,error,reload}
}
