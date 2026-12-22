import {api} from './api'
import {io} from 'socket.io-client'
import {useEffect,useRef,useState} from 'react'

const origin=new URL(import.meta.env.VITE_API_URL,window.location.href).origin
export const live=io(origin,{autoConnect:false,withCredentials:true})
export type Update={ticketId:string,version:number}
export type Alert={ticketId?:string,projectId?:string,feedbackId?:string,title:string,number:string,replyPreview?:string}

export function useLive<T=void>(event:string,handler:(data:T)=>void){
  const latest=useRef(handler)
  latest.current=handler
  useEffect(()=>{
    const listener=(data:T)=>latest.current(data)
    live.on(event,listener)
    return ()=>{live.off(event,listener)}
  },[event])
}

export function useTicketRoom(id:string,refresh:()=>void,revoked:()=>void){
  const actions=useRef({refresh,revoked})
  actions.current={refresh,revoked}
  useEffect(()=>{
    let active=true
    function join(){
      live.timeout(6000).emit('ticket:join',id,(error:Error|null,result:{ok:boolean})=>{
        if(!active||error)return
        if(result.ok)actions.current.refresh()
        else actions.current.revoked()
      })
    }
    if(live.connected)join()
    live.on('connect',join)
    return ()=>{
      active=false
      live.off('connect',join)
      if(live.connected)live.emit('ticket:leave')
    }
  },[id])
  useLive<Update>('ticket:revoked',event=>{if(event.ticketId===id)revoked()})
  useLive<Update>('ticket:updated',event=>{if(event.ticketId===id)refresh()})
}

type Presence={agentId:string,status:string}
export function usePresence(enabled:boolean){
  const [states,set]=useState<Record<string,string>>({})
  const [connected,status]=useState(live.connected)
  const [revision,bump]=useState(0)
  useLive('connect',()=>status(true))
  useLive('disconnect',()=>{status(false);set({})})
  function update({agentId,status}:Presence){
    bump(v=>v+1)
    set(old=>({...old,[agentId]:status}))
  }
  useLive<Presence>('agent:availabilityChanged',update)
  useLive<Presence>('agent:status',update)
  useEffect(()=>{
    if(!enabled||!connected)return
    const controller=new AbortController()
    const load=()=>api.get('/agents/availability',{signal:controller.signal})
      .then(r=>set(r.data)).catch(()=>{})
    const timer=setTimeout(load,150)
    const retry=setInterval(load,30000)
    return ()=>{clearTimeout(timer);clearInterval(retry);controller.abort()}
  },[enabled,connected,revision])
  return {states,connected}
}
