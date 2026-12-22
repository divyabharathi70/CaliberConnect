import {useState,useEffect} from 'react'
import {Link} from 'react-router-dom'
import {Bell,X,CheckCheck,Check,ChevronLeft,ChevronRight,Trash2} from 'lucide-react'
import {useLive,type Alert} from '../../services/live'
import {api,errorText} from '../../services/api'
import {ConfirmAction} from '../common/ConfirmAction'

type Item=Alert & {_id:string,isRead:boolean,timestamp:string}
type Inbox={items:Item[],total:number,unreadCount:number,limit:number}
export default function LiveAlerts(){
  const [data,set]=useState<Inbox>()
  const [open,toggle]=useState(false)
  const [toast,show]=useState<Alert>()
  const [page,go]=useState(1)
  const [unread,filter]=useState(false)
  const [revision,bump]=useState(0)
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [removal,remove]=useState<Item|null|undefined>()
  const [notice,notify]=useState('')
  const refresh=()=>bump(v=>v+1)
  useLive('connect',refresh)
  useLive('notification:read',refresh)
  useLive('queue:refresh',refresh)
  useLive('ticket:updated',refresh)
  useLive('project:accessChanged',()=>{
    show(undefined)
    set(undefined)
    refresh()
  })
  useLive<Alert>('notification:new',alert=>{
    refresh()
    show(alert)
  })
  useLive('ticket:revoked',()=>{
    show(undefined)
    set(undefined)
    refresh()
  })
  useEffect(()=>{
    const controller=new AbortController()
    api.get<Inbox>('/notifications',{params:{page,limit:8,unread},signal:controller.signal})
      .then(({data})=>{
        if(controller.signal.aborted)return
        if(!data.items.length&&page>1){go(1);return}
        set(data)
        fail('')
      }).catch(e=>{if(!controller.signal.aborted)fail(errorText(e))})
    return ()=>controller.abort()
  },[revision,page,unread])
  useEffect(()=>{
    if(!toast)return
    const timer=setTimeout(()=>show(undefined),4500)
    return ()=>clearTimeout(timer)
  },[toast])
  useEffect(()=>{
    if(!open||removal!==undefined)return
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')toggle(false)}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[open,removal])
  async function read(id?:string){
    wait(true)
    try{
      await api.patch('/notifications/'+(id?id+'/read':'read-all'))
      refresh()
    }catch(e){fail(errorText(e))}
    finally{wait(false)}
  }
  const count=data?.unreadCount||0
  const pages=data?Math.max(1,Math.ceil(data.total/data.limit)):1
  return <div className="relative">
    <button aria-label={'Notifications, '+count+' unread'} aria-expanded={open} className="relative p-2"
      onClick={()=>{toggle(!open);show(undefined);refresh()}}>
      <Bell size={19}/>
      {count>0&&<span className="absolute -top-1 -right-1 rounded-full bg-blue-600 px-1 text-xs text-white">{count>99?'99+':count}</span>}
    </button>
    {open&&<>
      <button aria-label="Dismiss panel" className="fixed inset-0 z-20 cursor-default" onClick={()=>toggle(false)}/>
      <div className="fixed right-3 top-16 z-30 bg-white border shadow-lg rounded-xl w-96 max-w-[94vw] max-h-[80dvh] overflow-auto">
        <div className="flex justify-between p-4"><strong className="text-base">Notifications</strong>
          <button aria-label="Close notifications" onClick={()=>toggle(false)}><X size={18}/></button></div>
        <div className="flex flex-wrap gap-3 px-4 pb-3 text-sm items-center">
          {['All','Unread'].map((name,i)=><button key={name} aria-pressed={unread===!!i}
            className={unread===!!i?'text-blue-700 font-semibold':'text-slate-500'}
            onClick={()=>{go(1);filter(!!i)}}>{name}</button>)}
          <button disabled={!count||busy} onClick={()=>read()} className="ml-auto flex items-center gap-1 text-xs text-blue-700"><CheckCheck size={15}/>Mark all read</button>
          <button disabled={!data||!data.total&&!unread||busy} onClick={()=>remove(null)} className="text-xs text-red-700">Clear all</button>
        </div>
        {notice&&<p role="status" className="px-4 text-xs text-green-700">{notice}</p>}
        {error?<div className="p-4 text-red-700">{error} <button className="underline" onClick={refresh}>Retry</button></div>:
          !data?<p className="p-4">Loading…</p>:!data.total?<p className="border-t p-5">{unread?'You’re all caught up.':'No notifications yet.'}</p>:
          data.items.map(item=><div key={item._id} className={'flex gap-2 border-t items-center px-4 '+(item.isRead?'':'bg-blue-50')}>
            <Link className="min-w-0 flex-1 py-3 text-slate-800 hover:no-underline" to={item.feedbackId?'/workspace/feedback':item.projectId?'/workspace/projects/'+item.projectId:'/workspace/tickets/'+item.ticketId}
              onClick={()=>{if(!item.isRead)void read(item._id);toggle(false)}}>
              <div>{item.title}</div>
              {item.replyPreview&&<p className="mt-1 break-words text-sm font-normal">{item.replyPreview}</p>}
              <p className="text-xs font-normal mt-1">{item.number} · {new Date(item.timestamp).toLocaleString()}</p>
            </Link>
            {!item.isRead&&<button aria-label={'Mark '+item.number+' read'} title="Mark read" className="p-2 text-blue-700" disabled={busy} onClick={()=>read(item._id)}><Check size={17}/></button>}
            <button aria-label={'Delete notification for '+item.number} title="Delete notification" className="p-2 text-red-700"
              onClick={()=>remove(item)} disabled={busy}><Trash2 size={16}/></button>
          </div>)}
        {pages>1&&<div className="border-t flex items-center justify-between p-3">
          <button aria-label="Previous notifications" disabled={page<=1} onClick={()=>go(page-1)}><ChevronLeft/></button>
          {page} / {pages}
          <button aria-label="More notifications" disabled={page>=pages} onClick={()=>go(page+1)}><ChevronRight/></button>
        </div>}
      </div>
    </>}
    {removal!==undefined&&<ConfirmAction title={removal?'Delete '+removal.title+' · '+removal.number+'?':'Clear all notifications?'}
      impact={removal?'This removes the notification from your inbox.':'This clears read and unread notifications from your inbox.'}
      label={removal?'Delete':'Clear all'} confirm={()=>api.delete('/notifications'+(removal?'/'+removal._id:''))}
      close={()=>remove(undefined)} done={()=>{notify(removal?'Notification deleted.':'Notifications cleared.');remove(undefined);go(1);refresh()}}/>}
    {toast&&!open&&<div role="status" className="fixed bottom-5 right-4 z-30 max-w-[calc(100vw-2rem)] rounded-lg bg-[#142B4A] px-5 py-4 text-white shadow-lg">
      <div>{toast.title} · {toast.number}</div>
      {toast.replyPreview&&<p className="mt-1 max-w-sm break-words text-sm text-white">{toast.replyPreview}</p>}
    </div>}
  </div>
}
