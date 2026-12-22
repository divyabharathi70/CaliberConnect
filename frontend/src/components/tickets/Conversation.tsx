import {useEffect,useState} from 'react'
import {useForm} from 'react-hook-form'
import {z} from 'zod'
import {zodResolver} from '@hookform/resolvers/zod'
import {LockKeyhole,RefreshCw,Send} from 'lucide-react'
import {api,errorText} from '../../services/api'
import {useLive,type Update} from '../../services/live'
import {Downloads,Upload,uploadBody,type Attachment} from './Files'

type Message={_id:string,senderName:string,role:string,message:string,createdAt:string,attachments:Attachment[]}
type Props={path:string,customer:boolean,canPost:boolean,closed:boolean,removable?:string,privateNotes?:boolean,scrollHistory?:boolean}
const schema=z.object({message:z.string().trim().min(1,'Write a message first.').max(4000)})

export function Conversation(props:Props){
  const [internal,toggle]=useState(false)
  return <div className="rounded-xl border bg-white p-5">
    <div className="flex flex-wrap gap-4 mb-4 border-b">
      {['Conversation',...(props.privateNotes?['Private notes']:[])].map((label,i)=>
        <button key={label} aria-pressed={internal===!!i} onClick={()=>toggle(!!i)}
          className={'pb-3 font-semibold flex items-center gap-2 '+(internal===!!i?'text-blue-700 border-b-2 border-blue-600':'text-slate-500')}>
          {!!i&&<LockKeyhole size={15}/>}{label}
        </button>)}
    </div>
    <Thread {...props} internal={internal} key={String(internal)}/>
  </div>
}

function Thread({path,internal,canPost,closed,customer,removable,scrollHistory}:Props&{internal:boolean}){
  const [files,select]=useState<File[]>([])
  const [page,go]=useState(1)
  const [revision,reload]=useState(0)
  const [sent,clearFiles]=useState(0)
  const [data,set]=useState<{items:Message[],more:boolean}>()
  const [error,fail]=useState('')
  useLive('connect',()=>reload(v=>v+1))
  useLive<Update>('message:new',event=>{
    if(path==='/tickets/'+event.ticketId && page===1)reload(v=>v+1)
  })
  const visibility=internal?'INTERNAL':'PUBLIC'
  const {register,handleSubmit,reset,formState:{isSubmitting,errors}}=useForm<z.infer<typeof schema>>({resolver:zodResolver(schema)})
  useEffect(()=>{
    const controller=new AbortController()
    fail('');set(undefined)
    api.get(path+'/comments',{params:{page,visibility},signal:controller.signal})
      .then(r=>set(r.data)).catch(e=>{if(!controller.signal.aborted)fail(errorText(e))})
    return ()=>controller.abort()
  },[page,revision,path,visibility])
  async function submit({message}:{message:string}){
    try{
      await api.post(path+'/comments',uploadBody({message,visibility},files))
      reset();select([]);clearFiles(v=>v+1);go(1);reload(v=>v+1)
    }catch(e){fail(errorText(e))}
  }
  return <div className="space-y-4">
    <div className="flex justify-between items-center gap-2 text-xs text-slate-500">
      <span>{internal?'Only support staff can read these notes and files.':'Visible to the customer and support team.'}</span>
      <button className="flex gap-1 items-center text-blue-700" onClick={()=>reload(v=>v+1)}><RefreshCw size={14}/>Refresh</button>
    </div>
    {data?.more&&<button onClick={()=>go(page+1)}>Older messages</button>}
    {!data&&!error&&<div className="h-12 bg-slate-50 animate-pulse"/>}
    {data&&!data.items.length&&<p className="text-sm">{internal?'No private notes yet.':'No messages yet.'}</p>}
    <div className={(scrollHistory?'max-h-[28rem] overflow-y-auto scroll-smooth pr-1 ':'')+'space-y-3'}>{data?.items.map(m=><article key={m._id} className={'rounded-lg p-4 '+(internal?'bg-amber-50':m.role==='CUSTOMER'?'bg-slate-50':'bg-blue-50')}>
      <div className="flex flex-wrap justify-between gap-2 mb-2">
        <strong>{m.senderName} <span className="font-normal text-xs text-slate-500">{m.role.replace('_',' ')}</span></strong>
        <time className="text-xs text-slate-500">{new Date(m.createdAt).toLocaleString()}</time>
      </div>
      <div className="whitespace-pre-wrap break-words">{m.message}</div>
      <Downloads files={m.attachments} path={path}
        removable={file=>Boolean(removable)&&!internal&&file.uploadedBy===removable}
        removed={()=>reload(v=>v+1)}/>
    </article>)}</div>
    {page>1&&<button onClick={()=>go(page-1)}>Newer messages</button>}
    {error&&<small role="alert">{error}</small>}
    {closed?<p>Conversation closed.</p>:!canPost?<p>Only the assigned agent can respond from this queue.</p>:
      <form className="space-y-3 border-t pt-4" onSubmit={handleSubmit(submit)}>
        <textarea rows={3} aria-label={internal?'Private note':'Public reply'} {...register('message')}
          className={internal?'bg-amber-50':''} placeholder={internal?'Write a private note…':customer?'Message the support team…':'Reply to the customer…'}/>
        {errors.message&&<small>{errors.message.message}</small>}
        <Upload key={sent} select={select}/>
        <button disabled={isSubmitting} className="primary !w-auto px-4"><Send size={16}/>{isSubmitting?'Saving…':internal?'Add private note':'Send reply'}</button>
      </form>}
  </div>
}

const feedbackSchema=z.object({rating:z.enum(['1','2','3','4','5']),comment:z.string().trim().max(1000)})
export function Feedback({path,customer}:{path:string,customer:boolean}){
  const [item,set]=useState<{rating:number,comment:string}|null>()
  const [error,fail]=useState('')
  const {register,handleSubmit,formState:{isSubmitting,errors}}=useForm<z.infer<typeof feedbackSchema>>({resolver:zodResolver(feedbackSchema)})
  const [revision,bump]=useState(0)
  useLive<Update>('ticket:updated',event=>{if(path==='/tickets/'+event.ticketId)bump(v=>v+1)})
  useLive('connect',()=>bump(v=>v+1))
  useEffect(()=>{api.get(path+'/feedback').then(r=>set(r.data)).catch(e=>fail(errorText(e)))},[path,revision])
  async function submit(values:z.infer<typeof feedbackSchema>){
    try{fail('');set((await api.post(path+'/feedback',{...values,rating:Number(values.rating)})).data)}
    catch(e){fail(errorText(e))}
  }
  return <div className="bg-white rounded-xl border p-5 space-y-3"><strong>Customer feedback</strong>
    {error&&<small>{error}</small>}
    {item?<p>{item.rating} / 5 · {item.comment||'Rating submitted'}</p>:item===null&&customer?
      <form onSubmit={handleSubmit(submit)} className="space-y-3">
        <select aria-label="Rating" {...register('rating')}><option value="">Rate your support</option>{[5,4,3,2,1].map(n=><option key={n} value={n}>{n} / 5</option>)}</select>
        {errors.rating&&<small>Choose a rating.</small>}
        <textarea aria-label="Feedback" placeholder="Comments (optional)" maxLength={1000} {...register('comment')}/>
        <button disabled={isSubmitting} className="primary">Submit feedback</button>
      </form>:<p>No rating yet.</p>}
  </div>
}

