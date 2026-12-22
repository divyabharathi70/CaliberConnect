import {useEffect,useState} from 'react'
import {Link,useNavigate,useParams} from 'react-router-dom'
import {api,errorText} from '../services/api'
import {FeedbackConversation,type FeedbackRecord} from '../components/feedback/FeedbackConversation'

const categories=['Technical Support','Product Experience','Service Quality','Knowledge Base','Feature Request','General Feedback']
type TicketChoice={_id:string,ticketNumber:string,subject:string}
type Result={items:FeedbackRecord[],total:number,page:number,limit:number,summary:Record<string,number>}

export default function CustomerFeedback(){
  const {ticketId:feedbackId}=useParams();const navigate=useNavigate()
  const [data,setData]=useState<Result>(),[page,setPage]=useState(1),[revision,reload]=useState(0),[error,setError]=useState('')
  const [selected,setSelected]=useState<FeedbackRecord>(),[detailError,setDetailError]=useState('')
  const [tickets,setTickets]=useState<TicketChoice[]>([]),[subject,setSubject]=useState(''),[category,setCategory]=useState(categories[0]),[description,setDescription]=useState(''),[rating,setRating]=useState(5),[ticketId,setTicketId]=useState(''),[files,setFiles]=useState<FileList|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
  useEffect(()=>{const controller=new AbortController();setError('');api.get<Result>('/customer-feedback',{params:{page,limit:10},signal:controller.signal}).then(r=>setData(r.data)).catch(e=>{if(!controller.signal.aborted)setError(errorText(e))});return()=>controller.abort()},[page,revision])
  useEffect(()=>{api.get<{items:TicketChoice[]}>('/tickets',{params:{limit:100}}).then(r=>setTickets(r.data.items)).catch(()=>setTickets([]))},[])
  useEffect(()=>{if(!feedbackId||feedbackId==='new'){setSelected(undefined);return}setSelected(undefined);setDetailError('');api.get<FeedbackRecord>('/customer-feedback/'+feedbackId).then(r=>setSelected(r.data)).catch(e=>setDetailError(errorText(e)))},[feedbackId,revision])
  async function submit(event:React.FormEvent){
    event.preventDefault();setBusy(true);setError('');setNotice('')
    try{
      const body=new FormData();body.append('subject',subject);body.append('category',category);body.append('description',description);body.append('rating',String(rating));if(ticketId)body.append('ticketId',ticketId)
      if(files)Array.from(files).forEach(file=>body.append('files',file))
      await api.post('/customer-feedback',body)
      setSubject('');setDescription('');setRating(5);setTicketId('');setFiles(null);setNotice('Feedback submitted. Thank you.');navigate('/workspace/feedback');reload(v=>v+1)
    }catch(e){setError(errorText(e))}finally{setBusy(false)}
  }
  const form=<form onSubmit={submit} className="max-w-3xl space-y-4 rounded-xl border bg-white p-5">
      <h3 className="text-lg font-semibold">New feedback</h3>
      <label className="block">Subject<input className="mt-1 w-full" required minLength={3} maxLength={160} value={subject} onChange={e=>setSubject(e.target.value)}/></label>
      <div className="grid gap-4 md:grid-cols-2"><label>Category<select className="mt-1 w-full" value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(item=><option key={item}>{item}</option>)}</select></label>
        <label>Related ticket (optional)<select className="mt-1 w-full" value={ticketId} onChange={e=>setTicketId(e.target.value)}><option value="">No related ticket</option>{tickets.map(t=><option key={t._id} value={t._id}>{t.ticketNumber} · {t.subject}</option>)}</select></label></div>
      <label className="block">Description<textarea className="mt-1 w-full" rows={5} required minLength={10} maxLength={4000} value={description} onChange={e=>setDescription(e.target.value)}/></label>
      <label className="block">Rating <span className="ml-2 inline-flex gap-1">{[1,2,3,4,5].map(value=><button type="button" key={value} aria-label={`${value} star rating`} aria-pressed={rating===value} className={value<=rating?'text-2xl text-amber-500':'text-2xl text-slate-300'} onClick={()=>setRating(value)}>★</button>)}</span></label>
      <label className="block text-sm">Attachment (optional)<input className="mt-1 block w-full" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={e=>setFiles(e.target.files)}/><small className="text-slate-500">Up to 3 files, 5 MB each.</small></label>
      {error&&<p role="alert" className="text-red-700">{error}</p>}<div className="flex gap-3"><button type="button" className="rounded-lg border px-4 py-2" onClick={()=>navigate('/workspace/feedback')}>Cancel</button><button className="primary !w-auto px-4" disabled={busy}>{busy?'Submitting…':'Send feedback'}</button></div>
    </form>
  if(feedbackId==='new')return <div className="max-w-4xl space-y-5"><Link className="text-blue-700" to="/workspace/feedback">← Back to feedback</Link><div><h2>Create feedback</h2><p className="text-slate-600">Tell us about your experience. The support team will reply here.</p></div>{form}</div>
  if(feedbackId)return <div className="max-w-4xl space-y-5"><Link className="text-blue-700" to="/workspace/feedback">← Back to feedback</Link>{detailError?<p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">{detailError}</p>:!selected?<p className="rounded-xl border bg-white p-5">Loading feedback…</p>:<><h2>Feedback details</h2><FeedbackConversation item={selected} admin={false} changed={()=>reload(v=>v+1)}/></>}</div>
  return <div className="w-full max-w-none space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2>Feedback</h2><p className="text-slate-600">Share your experience and follow replies from the support team.</p></div><Link className="primary !w-auto px-4" to="/workspace/feedback/new">Create feedback</Link></div>
    {notice&&<p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">{notice}</p>}
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">{error}</p>}
    <section className="customer-feedback-list overflow-hidden rounded-xl border bg-white">
      <div className="w-full overflow-x-auto"><table className="w-full table-fixed text-left"><thead><tr>{['Feedback ID','Subject','Category','Rating','Submitted date','Status','Actions'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>
        {data?.items.map(item=><tr key={item._id}><td className="font-mono text-xs">FB-{item._id.slice(-8).toUpperCase()}</td><td>{item.subject}</td><td>{item.category}</td><td className="whitespace-nowrap text-amber-600">{'★'.repeat(item.rating)} <span className="text-slate-600">{item.rating}/5</span></td><td className="whitespace-nowrap">{new Date(item.createdAt).toLocaleDateString()}</td><td><span className="rounded-full bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-800">{item.status.replaceAll('_',' ')}</span></td><td><Link className="inline-block rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-800" to={'/workspace/feedback/'+item._id}>View</Link></td></tr>)}
      </tbody></table></div>
      {!data&&!error&&<p className="p-6 text-slate-600">Loading feedback…</p>}{data&&!data.items.length&&<p className="p-8 text-center text-slate-600">You have not submitted feedback yet.</p>}
      {data&&<div className="flex items-center gap-3 border-t p-4 text-sm text-slate-600"><span className="mr-auto">{data.total} feedback records</span><button disabled={page===1} onClick={()=>setPage(v=>v-1)}>Previous</button>{page} / {Math.max(1,Math.ceil(data.total/data.limit))}<button disabled={page*data.limit>=data.total} onClick={()=>setPage(v=>v+1)}>Next</button></div>}
    </section>
  </div>
}
