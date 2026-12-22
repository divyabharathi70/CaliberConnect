import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {api,errorText} from '../services/api'
import FilterDropdown from '../components/common/FilterDropdown'
import {Trash2} from 'lucide-react'
import {IconAction} from '../components/common/IconAction'

type CompanyInfo={companyName?:string,contactEmail?:string,phone?:string,address?:string,website?:string,industry?:string,companySize?:string}
type RequestItem={_id:string,name:string,email:string,phone?:string,designation?:string,companyId?:CompanyInfo,
  approvalStatus:string,createdAt:string,approvedAt?:string,rejectedAt?:string,rejectionReason?:string,
  approvalHistory?:{status:string,date:string,reason?:string,adminId?:{name?:string}}[]}
type Summary={pending:number,approved:number,rejected:number,suspended:number}
type Result={items:RequestItem[],total:number,page:number,limit:number,summary:Summary}
type Decision='APPROVE'|'REJECT'

const notProvided='Not provided'
const value=(input:unknown)=>typeof input==='string'&&input.trim()?input:notProvided
const badge:Record<string,string>={PENDING:'bg-amber-100 text-amber-800',APPROVED:'bg-green-100 text-green-800',
  REJECTED:'bg-red-100 text-red-800',SUSPENDED:'bg-slate-200 text-slate-700'}

export default function CustomerRequests({pendingCount}:{pendingCount:number}){
  const [status,setStatus]=useState('ALL')
  const [search,setSearch]=useState('')
  const [page,setPage]=useState(1)
  const [revision,reload]=useState(0)
  const [data,setData]=useState<Result>()
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [selectedId,select]=useState('')
  const [decisionId,setDecisionId]=useState('')
  const [detail,setDetail]=useState<RequestItem>()
  const [detailBusy,setDetailBusy]=useState(false)
  const [detailError,setDetailError]=useState('')
  const [decision,setDecision]=useState<Decision>()
  const [reason,setReason]=useState('')
  const [busy,setBusy]=useState(false)
  const [decisionError,setDecisionError]=useState('')
  const [actionError,setActionError]=useState('')
  useEffect(()=>{
    const controller=new AbortController()
    const timer=setTimeout(()=>api.get<Result>('/customers/requests',{params:{page,limit:10,status,search},signal:controller.signal})
      .then(response=>{setData(response.data);setError('')})
      .catch(e=>{if(!controller.signal.aborted)setError(errorText(e))}),200)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[page,status,search,revision])
  useEffect(()=>{
    if(!selectedId){setDetail(undefined);return}
    const controller=new AbortController()
    setDetail(undefined);setDetailError('');setDetailBusy(true)
    api.get<RequestItem>('/customers/requests/'+selectedId,{signal:controller.signal})
      .then(response=>setDetail(response.data))
      .catch(e=>{if(!controller.signal.aborted)setDetailError(errorText(e))})
      .finally(()=>{if(!controller.signal.aborted)setDetailBusy(false)})
    return ()=>controller.abort()
  },[selectedId,revision])
  async function submitDecision(){
    if(!decisionId||!decision||busy)return
    if(decision==='REJECT'&&!reason.trim()){setDecisionError('Enter a rejection reason.');return}
    setBusy(true);setDecisionError('')
    try{
      await api.patch('/customers/'+decisionId+'/approval',{action:decision,reason:reason.trim()||undefined})
      setNotice(decision==='APPROVE'?'Customer approved.':'Registration rejected.')
      setDecision(undefined);setDecisionId('');setReason('');select('');reload(v=>v+1)
    }catch(e){setDecisionError(errorText(e))}finally{setBusy(false)}
  }
  async function deleteRequest(item:RequestItem){
    if(!window.confirm(`Delete the customer request for ${item.name}?`))return
    setActionError('')
    try{
      await api.delete('/customers/'+item._id)
      setNotice('Customer request deleted.');reload(v=>v+1)
    }catch(e){setActionError(errorText(e))}
  }
  function beginDecision(item:RequestItem,next:Decision){
    setDecisionId(item._id);setDecision(next);setReason('');setDecisionError('')
  }
  const company=detail?.companyId
  const currentStatus=detail?.approvalStatus??'PENDING'
  return <div className="max-w-[1500px] space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2>Customer Requests</h2>
      <p className="text-slate-600">Review customer registrations and submitted company details.</p></div>
      <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-800">{pendingCount} pending</span>
    </div>
    {notice&&<p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">{notice}</p>}
    {actionError&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{actionError}</p>}
    <div className="grid gap-3 sm:grid-cols-3">
      {[['Total Pending Requests',data?.summary.pending],['Approved Requests',data?.summary.approved],['Rejected Requests',data?.summary.rejected]].map(([label,count])=>
        <div className="rounded-xl border bg-white p-4" key={String(label)}><p className="text-sm text-slate-600">{label}</p>
          <strong className="mt-1 block text-2xl">{count??'—'}</strong></div>)}
    </div>
    <section className="customer-requests-panel overflow-hidden rounded-xl border bg-white">
      <div className="grid w-full grid-cols-1 items-center gap-3 border-b p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <input aria-label="Search customer requests" className="w-full max-w-[320px]" type="search" maxLength={100}
          placeholder="Search name, email or company" value={search} onChange={event=>{setSearch(event.target.value);setPage(1)}}/>
        <FilterDropdown label="Filter customer requests" className="!w-auto justify-self-end" value={status} options={[{value:'ALL',label:'All Requests'},{value:'PENDING',label:'Pending'},{value:'APPROVED',label:'Approved'},{value:'REJECTED',label:'Rejected'}]} onChange={value=>{setStatus(value);setPage(1)}}/>
      </div>
      {error?<p role="alert" className="p-5 text-red-700">{error} <button className="underline" onClick={()=>reload(v=>v+1)}>Retry</button></p>:
      !data?<div aria-label="Loading customer requests" className="h-32 animate-pulse bg-slate-50"/>:
      !data.items.length?<div className="p-12 text-center text-slate-600">No customer requests match this filter.</div>:
      <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left"><thead><tr>
        {['Request ID','Customer name','Email','Company','Contact number','Registration date','Approval status','Actions'].map(label=><th key={label}>{label}</th>)}
      </tr></thead><tbody>{data.items.map(item=><tr key={item._id}>
        <td className="max-w-32 break-all text-xs">{item._id}</td><td>{item.name}</td><td>{item.email}</td>
        <td>{item.companyId?.companyName??notProvided}</td><td>{item.phone??notProvided}</td>
        <td className="whitespace-nowrap">{new Date(item.createdAt).toLocaleDateString()}</td>
        <td><span className={'rounded-full px-2 py-1 text-xs font-semibold '+badge[item.approvalStatus]}>{item.approvalStatus}</span></td>
        <td><div className="flex items-center gap-2 whitespace-nowrap">
          {item.approvalStatus==='PENDING'&&<><button className="rounded-md bg-green-600 px-2.5 py-1.5 text-sm font-semibold text-white" onClick={()=>beginDecision(item,'APPROVE')}>Approve</button>
            <button className="rounded-md bg-amber-100 px-2.5 py-1.5 text-sm font-semibold text-amber-800" onClick={()=>beginDecision(item,'REJECT')}>Reject</button></>}
          <IconAction label={item.approvalStatus==='APPROVED'?'Suspend the customer before deleting':'Delete request'} icon={Trash2} tone="red"
            disabled={item.approvalStatus==='APPROVED'} onClick={()=>void deleteRequest(item)}/>
        </div></td>
      </tr>)}</tbody></table></div>}
      {data&&<div className="flex items-center gap-3 border-t p-4 text-sm text-slate-600"><span className="mr-auto">{data.total} requests</span>
        <button disabled={page===1} onClick={()=>setPage(v=>v-1)}>Previous</button>{page} / {Math.max(1,Math.ceil(data.total/data.limit))}
        <button disabled={page*data.limit>=data.total} onClick={()=>setPage(v=>v+1)}>Next</button>
      </div>}
    </section>
    {!!selectedId&&<div className="fixed inset-0 z-40 flex justify-end bg-slate-950/40" onMouseDown={event=>{if(event.target===event.currentTarget)select('')}}>
      <aside role="dialog" aria-modal="true" aria-label="Customer registration details" className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
        <header className="flex items-start justify-between border-b p-5"><div><h2 className="text-xl font-semibold">Registration details</h2>
          {detail&&<p className="mt-1 break-all text-sm text-slate-500">Request {detail._id}</p>}</div>
          <button aria-label="Close details" className="rounded-lg px-3 py-2 text-xl" onClick={()=>select('')}>×</button></header>
        {detailBusy?<div className="m-5 h-32 animate-pulse rounded-xl bg-slate-50"/>:detailError?<p role="alert" className="m-5 text-red-700">{detailError}</p>:detail&&<>
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            <div className="flex items-center justify-between"><span className={'rounded-full px-3 py-1 text-sm font-semibold '+badge[currentStatus]}>{currentStatus}</span>
              <span className="text-sm text-slate-500">Registered {new Date(detail.createdAt).toLocaleString()}</span></div>
            <section className="space-y-2"><h3 className="font-semibold">Personal Information</h3>
              <Info label="Full name" value={detail.name}/><Info label="Email address" value={detail.email}/>
              <Info label="Phone number" value={detail.phone}/><Info label="Designation" value={detail.designation}/>
            </section>
            <section className="space-y-2"><h3 className="font-semibold">Company Information</h3>
              <Info label="Company name" value={company?.companyName}/><Info label="Company email" value={company?.contactEmail}/>
              <Info label="Company website" value={company?.website}/><Info label="Industry" value={company?.industry}/>
              <Info label="Company size" value={company?.companySize}/><Info label="Company phone" value={company?.phone}/>
              <Info label="Company address" value={company?.address}/>
            </section>
            {detail.approvalHistory?.length&&<section className="space-y-2"><h3 className="font-semibold">Approval history</h3>
              {detail.approvalHistory.map((event,index)=><p className="text-sm text-slate-600" key={index}>{event.status} · {new Date(event.date).toLocaleString()}
                {event.adminId?.name&&' · '+event.adminId.name}{event.reason&&' · '+event.reason}</p>)}</section>}
            {detail.rejectionReason&&<Info label="Rejection reason" value={detail.rejectionReason}/ >}
          </div>
          {currentStatus==='PENDING'&&<footer className="flex justify-end gap-3 border-t p-5">
            <button className="rounded-lg border border-red-200 px-4 py-2 font-semibold text-red-700" onClick={()=>beginDecision(detail,'REJECT')}>Reject Request</button>
            <button className="primary !w-auto px-4" onClick={()=>beginDecision(detail,'APPROVE')}>Approve Customer</button>
          </footer>}
        </>}
      </aside>
    </div>}
    {decision&&<div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4">
      <section role="dialog" aria-modal="true" aria-label={decision==='APPROVE'?'Confirm approval':'Confirm rejection'} className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <h3 className="text-lg font-semibold">{decision==='APPROVE'?'Approve customer registration?':'Reject customer request?'}</h3>
        {decision==='REJECT'?<label className="mt-4 block">Rejection reason<textarea className="mt-1 w-full" rows={4} maxLength={500} value={reason} onChange={event=>setReason(event.target.value)}/></label>:
          <p className="mt-3 text-slate-600">The customer will be able to sign in after approval.</p>}
        {decisionError&&<p role="alert" className="mt-3 text-sm text-red-700">{decisionError}</p>}
        <div className="mt-5 flex justify-end gap-3"><button disabled={busy} className="rounded-lg border px-4 py-2" onClick={()=>{setDecision(undefined);setDecisionId('')}}>Cancel</button>
          <button disabled={busy} className={decision==='REJECT'?'rounded-lg bg-red-700 px-4 py-2 font-semibold text-white':'primary !w-auto px-4'} onClick={()=>void submitDecision()}>
            {busy?'Saving…':decision==='APPROVE'?'Approve':'Reject request'}</button></div>
      </section>
    </div>}
  </div>
}

function Info({label,value:input}:{label:string,value:unknown}){
  return <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3 text-sm"><span className="text-slate-500">{label}</span><span className="break-words">{value(input)}</span></div>
}
