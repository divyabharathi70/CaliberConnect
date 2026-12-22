import {useState} from 'react'
import {Link} from 'react-router-dom'
import {z} from 'zod'
import {useForm} from 'react-hook-form'
import {zodResolver} from '@hookform/resolvers/zod'
import {api,errorText} from '../services/api'
import {useResource} from '../hooks/useResource'
import {Loading,Pages} from '../components/common/Support'
import {date,type Ticket} from '../components/tickets/Tickets'

type Incident={_id:string,__v:number,title:string,tickets:Ticket[],resolvedAt?:string,
  updates:{author:string,timestamp:string,message:string}[]}
const schema=z.object({title:z.string().trim().min(3).max(160),message:z.string().trim().max(2000),resolve:z.boolean()})
function Linker({item,finish}:{item?:Incident,finish:()=>void}){
  const [added,choose]=useState<Ticket[]>([])
  const [search,query]=useState('')
  const [same,filter]=useState(true)
  const [error,fail]=useState('')
  const [page,go]=useState(1)
  const {register,handleSubmit,formState:{errors,isSubmitting}}=useForm<z.infer<typeof schema>>({
    resolver:zodResolver(schema),defaultValues:{title:item?.title||'',message:'',resolve:false}
  })
  const category=item?.tickets[0]?.category||added[0]?.category
  const params=new URLSearchParams({page:String(page),search,limit:'6'})
  if(same&&category)params.set('category',category)
  const list=useResource<{items:Ticket[],total:number}>('/tickets?'+params)
  async function submit({title,message,resolve}:z.infer<typeof schema>){
    const tickets=added.map(t=>t._id)
    if(!tickets.length&&!message){fail(item?'Link a ticket or add an update.':'Select at least one ticket.');return}
    if(resolve&&!message){fail('Enter the resolution.');return}
    if(resolve&&!confirm('Resolve this incident? Linked ticket statuses will stay unchanged.'))return
    try{
      if(item)await api.patch('/incidents/'+item._id,{tickets:tickets.length?tickets:undefined,message:message||undefined,version:item.__v,resolve})
      else await api.post('/incidents',{tickets,title})
      finish()
    }catch(e){fail(errorText(e))}
  }
  return <form className="panel space-y-4" onSubmit={handleSubmit(submit)}>
    {item?<h3>{item.title}</h3>:<label>Incident title<input {...register('title')}/></label>}
    {errors.title&&<small>{errors.title.message}</small>}
    <input type="search" placeholder="Find tickets by number or subject keyword" aria-label="Find tickets" value={search} maxLength={100} onChange={e=>{query(e.target.value);go(1)}}/>
    {category&&<label className="flex gap-2 items-center"><input type="checkbox" className="!w-4 !h-4" checked={same} onChange={e=>{filter(e.target.checked);go(1)}}/>Suggest tickets in {category}</label>}
    {added.map(t=><button key={t._id} type="button" className="rounded-lg p-2 mr-2 bg-blue-50 text-blue-700" onClick={()=>{choose(added.filter(a=>a!==t));go(1)}}>{t.ticketNumber} ×</button>)}
    {!list.data?<Loading error={list.error} reload={list.reload}/>:<div>
      {list.data.items.map(t=>{
        const selected=[...added,...item?.tickets||[]].some(a=>a._id===t._id)
        return <button type="button" disabled={selected} key={t._id} className="block text-left border-b py-2 w-full" onClick={()=>{choose([...added,t]);go(1)}}>
          {selected?'✓':'+'} {t.ticketNumber} · {t.subject}</button>
      })}
      <Pages page={page} size={6} total={list.data.total} go={go}/>
    </div>}
    {item&&<><label>Incident update or resolution<textarea rows={4} maxLength={2000} {...register('message')}/></label>
      <label className="flex gap-2 items-center"><input className="!w-4 !h-4" type="checkbox" {...register('resolve')}/>Mark incident resolved</label></>}
    {error&&<small>{error}</small>}
    <div className="flex gap-5"><button className="primary !w-auto px-5" disabled={isSubmitting}>Save incident</button>
      <button type="button" onClick={finish}>Cancel</button></div>
  </form>
}

export default function Incidents(){
  const [page,go]=useState(1)
  const [search,query]=useState('')
  const [editing,edit]=useState<Incident|null>()
  const {data,error,reload}=useResource<{items:Incident[],total:number}>('/incidents?'+new URLSearchParams({search,page:String(page)}))
  return <><div className="flex justify-between items-center"><h2>Common incidents</h2>
    {editing===undefined&&<button className="primary !w-auto px-4" onClick={()=>edit(null)}>New incident</button>}</div>
    <p>Staff can view an incident only when they have access to every linked ticket.</p>
    {editing!==undefined?<Linker item={editing??undefined} finish={()=>{edit(undefined);go(1);query('');reload()}}/>:<>
      <input type="search" className="max-w-md" aria-label="Search incidents" placeholder="Search incidents" maxLength={100} value={search} onChange={e=>{query(e.target.value);go(1)}}/>
      {!data?<Loading error={error} reload={reload}/>:<>
        {!data.total&&<p className="panel">No incidents found.</p>}
        {data.items.map(i=><div className="panel" key={i._id}><h3>{i.title}</h3>
          <p>{i.resolvedAt?'Resolved · '+date(i.resolvedAt):'Open'} · {i.tickets.length} linked</p>
          {i.tickets.map(t=><Link className="block py-2" key={t._id} to={'/workspace/tickets/'+t._id}>{t.ticketNumber} · {t.subject}</Link>)}
          {i.updates.map((u,index)=><div key={index} className="border-t py-3 whitespace-pre-wrap">{u.message}<p className="text-xs">{u.author} · {date(u.timestamp)}</p></div>)}
          {!i.resolvedAt&&<button className="text-blue-700 mt-3" onClick={()=>edit(i)}>Link tickets or post an update</button>}
        </div>)}
        <Pages page={page} total={data.total} go={go}/>
      </>}
    </>}
  </>
}
