import {useEffect,useState} from 'react'
import {Link,useParams} from 'react-router-dom'
import {api,errorText} from '../services/api'
import {FeedbackConversation,type FeedbackRecord} from '../components/feedback/FeedbackConversation'
import FilterDropdown from '../components/common/FilterDropdown'

type Result={items:FeedbackRecord[],total:number,page:number,limit:number,summary:Record<string,number>}
const states=['NEW','IN_REVIEW','REPLIED','RESOLVED']
const categories=['Technical Support','Product Experience','Service Quality','Knowledge Base','Feature Request','General Feedback']
export default function Feedback(){
  const {ticketId:feedbackId}=useParams()
  const [page,setPage]=useState(1),[status,setStatus]=useState(''),[category,setCategory]=useState(''),[rating,setRating]=useState(''),[search,setSearch]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('')
  const [data,setData]=useState<Result>(),[error,setError]=useState(''),[revision,reload]=useState(0),[selected,setSelected]=useState<FeedbackRecord>(),[detailError,setDetailError]=useState(''),[actionError,setActionError]=useState('')
  useEffect(()=>{const controller=new AbortController();setData(undefined);setError('');api.get<Result>('/customer-feedback',{params:{page,limit:10,...(status?{status}:{}),...(category?{category}:{}),...(rating?{rating}:{}),...(search?{search}:{}),...(from?{from}:{}),...(to?{to}:{})},signal:controller.signal}).then(r=>setData(r.data)).catch(e=>{if(!controller.signal.aborted)setError(errorText(e))});return()=>controller.abort()},[page,status,category,rating,search,from,to,revision])
  useEffect(()=>{if(!feedbackId){setSelected(undefined);return}setSelected(undefined);setDetailError('');api.get<FeedbackRecord>('/customer-feedback/'+feedbackId).then(r=>setSelected(r.data)).catch(e=>setDetailError(errorText(e)))},[feedbackId,revision])
  async function setItemStatus(item:FeedbackRecord,next:string){setActionError('');try{await api.patch('/customer-feedback/'+item._id+'/status',{status:next});reload(v=>v+1)}catch(e){setActionError(errorText(e))}}
  const count=(key:string)=>data?.summary[key]??0
  if(feedbackId)return <div className="max-w-5xl space-y-5"><Link className="text-blue-700" to="/workspace/feedback">← Back to feedback</Link>{detailError?<p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">{detailError}</p>:!selected?<p className="rounded-xl border bg-white p-5">Loading feedback…</p>:<><div className="flex flex-wrap items-center justify-between gap-3"><h2>Feedback details</h2><label className="flex items-center gap-2">Status<select aria-label="Update feedback status" className="!w-auto" value={selected.status} onChange={e=>void setItemStatus(selected,e.target.value)}>{states.map(v=><option key={v}>{v}</option>)}</select></label></div>{actionError&&<p role="alert" className="text-red-700">{actionError}</p>}<FeedbackConversation item={selected} admin changed={()=>reload(v=>v+1)}/></>}</div>
  return <div className="max-w-[1500px] space-y-5">
    <div><h2>Feedback</h2><p className="text-slate-600">Review customer feedback, reply, and track resolution.</p></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{[['Total Feedback',count('TOTAL')],['New Feedback',count('NEW')],['In Review',count('IN_REVIEW')],['Replied',count('REPLIED')],['Resolved',count('RESOLVED')]].map(([label,value])=><article key={String(label)} className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-600">{label}</p><strong className="mt-1 block text-2xl">{value}</strong></article>)}</div>
    <section className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex flex-wrap gap-3"><input aria-label="Search customer or company" className="max-w-sm" placeholder="Customer, company or subject" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}/>
        <FilterDropdown label="Feedback category" className="!w-auto" value={category} options={[{value:'',label:'All categories'},...categories.map(value=>({value,label:value}))]} onChange={value=>{setCategory(value);setPage(1)}}/>
        <FilterDropdown label="Feedback rating" className="!w-auto" value={rating} options={[{value:'',label:'All ratings'},...[5,4,3,2,1].map(value=>({value:String(value),label:`${value} stars`}))]} onChange={value=>{setRating(value);setPage(1)}}/>
        <FilterDropdown label="Feedback status" className="!w-auto" value={status} options={[{value:'',label:'All statuses'},...states.map(value=>({value,label:value.replaceAll('_',' ')}))]} onChange={value=>{setStatus(value);setPage(1)}}/>
        <label className="flex items-center gap-2 text-sm">From<input aria-label="From date" type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1)}}/></label><label className="flex items-center gap-2 text-sm">To<input aria-label="To date" type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1)}}/></label>
      </div>
      {actionError&&<p role="alert" className="text-red-700">{actionError}</p>}{error&&<p role="alert" className="text-red-700">{error} <button className="underline" onClick={()=>reload(v=>v+1)}>Retry</button></p>}
      {!data&&!error?<p className="p-6 text-slate-600">Loading feedback…</p>:data&&!data.items.length?<p className="p-8 text-center text-slate-600">No feedback matches these filters.</p>:data&&<div className="overflow-x-auto"><table className="w-full min-w-[1080px] text-left"><thead><tr>{['Feedback ID','Customer','Company','Subject','Category','Rating','Submitted','Actions'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>
        {data.items.map(item=><tr key={item._id}><td className="font-mono text-xs">FB-{item._id.slice(-8).toUpperCase()}</td><td>{item.customerId?.name}<small className="block text-slate-500">{item.customerId?.email}</small></td><td>{item.companyId?.companyName??'—'}</td><td className="max-w-48">{item.subject}</td><td>{item.category}</td><td className="whitespace-nowrap text-amber-600">{'★'.repeat(item.rating)} <span className="text-slate-600">{item.rating}/5</span></td><td className="whitespace-nowrap">{new Date(item.createdAt).toLocaleDateString()}</td><td><Link className="inline-block rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-800" to={'/workspace/feedback/'+item._id}>View</Link></td></tr>)}
      </tbody></table></div>}
      {data&&<div className="flex items-center gap-3 border-t pt-3 text-sm text-slate-600"><span className="mr-auto">{data.total} feedback records</span><button disabled={page===1} onClick={()=>setPage(v=>v-1)}>Previous</button>{page} / {Math.max(1,Math.ceil(data.total/data.limit))}<button disabled={page*data.limit>=data.total} onClick={()=>setPage(v=>v+1)}>Next</button></div>}
    </section>
  </div>
}
