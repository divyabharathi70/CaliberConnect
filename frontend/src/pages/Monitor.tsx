import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {api,errorText} from '../services/api'
import {useResource} from '../hooks/useResource'
import {Pages,Loading} from '../components/common/Support'
import {Badge,date} from '../components/tickets/Tickets'

type Policy={priority:string,response:number,resolution:number|null}
type Row={_id:string,number:string,subject:string,priority:string,state:string,firstResponseAt?:string,
  deadlines:{kind:string,due:string}[],escalation?:{actor:string,timestamp:string,reason?:string,newValue:string}}

function Settings(){
  const {data,error,reload}=useResource<Policy[]>('/sla/settings')
  const [notice,show]=useState('')
  const [saving,set]=useState(false)
  async function save(priority:string,values:FormData){
    set(true);show('')
    try{
      await api.put('/sla/settings',{priority,response:Number(values.get('response')),resolution:Number(values.get('resolution'))||null})
      show(priority+' targets saved.');reload()
    }catch(e){show(errorText(e))}finally{set(false)}
  }
  if(!data)return <Loading error={error} reload={reload}/>
  return <details className="panel"><summary className="cursor-pointer font-semibold">Configure SLA targets</summary>
    <p className="my-3">Development targets in minutes. Changes apply to new and reprioritized tickets. Leave resolution blank to disable it.</p>
    {data.map(item=><form key={item.priority} className="flex gap-4 items-center flex-wrap py-2 border-t" onSubmit={e=>{e.preventDefault();save(item.priority,new FormData(e.currentTarget))}}>
      <div className="w-24"><Badge value={item.priority}/></div>
      <label>First response<input name="response" required min={1} max={525600} type="number" defaultValue={item.response}/></label>
      <label>Resolution<input name="resolution" min={1} max={525600} type="number" defaultValue={item.resolution??''}/></label>
      <button className="text-blue-700" disabled={saving}>Save {item.priority}</button>
    </form>)}<p role="status">{notice}</p></details>
}

export default function Monitor({admin}:{admin:boolean}){
  const [page,go]=useState(1)
  const [filter,set]=useState('all')
  const [now,tick]=useState(Date.now())
  useEffect(()=>{const timer=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(timer)},[])
  const {data,error,reload}=useResource<{items:Row[],total:number}>('/sla?page='+page+'&filter='+filter,15000)
  function remaining(due:string){
    const seconds=Math.round((Date.parse(due)-now)/1000)
    const n=Math.abs(seconds)
    return <strong className={seconds<=0?'text-red-600':seconds<=600?'text-amber-700':'text-slate-700'}>
      {Math.floor(n/3600)}h {Math.floor(n/60)%60}m {n%60}s {seconds<=0?'overdue':'left'}</strong>
  }
  return <><h2>SLA monitoring</h2>{admin&&<Settings/>}
    <div className="flex gap-2 flex-wrap">{Object.entries({all:'Active tickets',soon:'Due soon',late:'Overdue',escalated:'Escalated'}).map(([key,label])=>
      <button key={key} className={'rounded-lg px-4 py-2 '+(filter===key?'bg-blue-600 text-white':'bg-white border')} onClick={()=>{set(key);go(1)}}>{label}</button>)}</div>
    {!data?<Loading error={error} reload={reload}/>:<div className="panel">
      {!data.items.length&&<p>No active tickets match this filter.</p>}
      {data.items.map(item=><div key={item._id} className="grid md:grid-cols-2 gap-3 border-b py-4">
        <div><Link to={'/workspace/tickets/'+item._id}>{item.number} · {item.subject}</Link>
          <div className="my-2"><Badge value={item.priority}/></div>
          {item.escalation&&<p className="text-xs">Escalated by {item.escalation.actor} · {date(item.escalation.timestamp)} · {item.escalation.reason||item.escalation.newValue}</p>}</div>
        <div>{item.firstResponseAt&&<p>First reply · {date(item.firstResponseAt)}</p>}
          {item.deadlines.map(d=><div key={d.kind}><span className="capitalize">{d.kind}</span> · {remaining(d.due)}<p className="text-xs">{date(d.due)}</p></div>)}</div>
      </div>)}
      <Pages page={page} total={data.total} go={go} size={15}/>
    </div>}
  </>
}
