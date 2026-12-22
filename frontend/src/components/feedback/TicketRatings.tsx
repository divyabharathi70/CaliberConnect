import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {api,errorText} from '../../services/api'
type Rating={_id:string,rating:number,comment:string,createdAt:string,customerId?:{name:string,email:string},ticketId?:{_id:string,ticketNumber:string,subject:string}}
type Result={items:Rating[],total:number,page:number,limit:number}
export default function TicketRatings(){
  const [page,setPage]=useState(1),[data,setData]=useState<Result>(),[error,setError]=useState('')
  useEffect(()=>{const controller=new AbortController();api.get<Result>('/feedback',{params:{page,limit:10},signal:controller.signal}).then(r=>setData(r.data)).catch(e=>{if(!controller.signal.aborted)setError(errorText(e))});return()=>controller.abort()},[page])
  return <section className="space-y-3 rounded-xl border bg-white p-5"><h3 className="text-lg font-semibold">Ticket ratings</h3><p className="text-sm text-slate-600">Existing ratings submitted after ticket closure.</p>
    {error?<p role="alert" className="text-red-700">{error}</p>:!data?<p className="text-slate-500">Loading ratings…</p>:!data.items.length?<p className="text-slate-500">No ticket ratings yet.</p>:<div className="space-y-3">{data.items.map(item=><article key={item._id} className="rounded-lg border p-4"><div className="flex flex-wrap justify-between gap-2"><strong>{item.customerId?.name??'Customer'} · {item.ticketId?<Link to={'/workspace/tickets/'+item.ticketId._id}>{item.ticketId.ticketNumber} · {item.ticketId.subject}</Link>:'Ticket unavailable'}</strong><span className="whitespace-nowrap text-amber-600">{'★'.repeat(item.rating)}{'☆'.repeat(5-item.rating)} {item.rating}/5</span></div>{item.comment&&<p className="mt-2 whitespace-pre-wrap">{item.comment}</p>}<time className="mt-2 block text-xs text-slate-500">{new Date(item.createdAt).toLocaleString()}</time></article>)}</div>}
    {data&&<div className="flex items-center gap-3 text-sm text-slate-600"><span className="mr-auto">{data.total} ticket ratings</span><button disabled={page===1} onClick={()=>setPage(v=>v-1)}>Previous</button>{page} / {Math.max(1,Math.ceil(data.total/data.limit))}<button disabled={page*data.limit>=data.total} onClick={()=>setPage(v=>v+1)}>Next</button></div>}
  </section>
}
