import {useState} from 'react'
import {api,errorText} from '../../services/api'

export type FeedbackRecord={_id:string,subject:string,category:string,description:string,rating:number,status:string,createdAt:string,updatedAt:string,
  customerId?:{_id:string,name:string,email:string,phone?:string,designation?:string,approvalStatus?:string,createdAt?:string},
  companyId?:{companyName:string},ticketId?:{_id:string,ticketNumber:string,subject:string},
  attachments?:FileRef[],messages?:Message[]}
type FileRef={_id:string,originalName:string,mimeType:string,size:number}
type Message={_id:string,message:string,senderName:string,senderRole:string,createdAt:string,attachments?:FileRef[]}

export function FeedbackConversation({item,admin,changed}:{item:FeedbackRecord,admin:boolean,changed:()=>void}){
  const [message,setMessage]=useState(''),[files,setFiles]=useState<FileList|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  async function send(event:React.FormEvent){
    event.preventDefault();if(busy)return
    setBusy(true);setError('');setNotice('')
    try{
      const body=new FormData();body.append('message',message)
      if(files)Array.from(files).forEach(file=>body.append('files',file))
      await api.post('/customer-feedback/'+item._id+'/messages',body)
      setMessage('');setFiles(null);setNotice('Reply sent.');changed()
    }catch(e){setError(errorText(e))}finally{setBusy(false)}
  }
  async function openFile(file:FileRef){
    try{const response=await api.get('/customer-feedback/'+item._id+'/attachments/'+file._id,{responseType:'blob'});const url=URL.createObjectURL(response.data);const link=document.createElement('a');link.href=url;link.download=file.originalName;link.click();URL.revokeObjectURL(url)}catch(e){setError(errorText(e))}
  }
  const allFiles=(item.attachments??[])
  return <div className="space-y-5">
    {admin&&item.customerId&&<section className="rounded-xl border bg-slate-50 p-4"><h4 className="font-semibold">Customer details</h4>
      <p className="mt-2">{item.customerId.name} · {item.customerId.email}</p><p className="text-sm text-slate-600">{item.companyId?.companyName??'Company not provided'}{item.customerId.phone?' · '+item.customerId.phone:''}</p>
      {item.customerId.designation&&<p className="text-sm text-slate-600">{item.customerId.designation}</p>}</section>}
    <section className="rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-lg font-semibold">{item.subject}</h3><p className="text-sm text-slate-600">{item.category} · Submitted {new Date(item.createdAt).toLocaleString()}</p></div>
        <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-800">{item.status.replaceAll('_',' ')}</span></div>
      <div className="mt-4 text-amber-600" aria-label={`${item.rating} out of 5 stars`}>{'★'.repeat(item.rating)}{'☆'.repeat(5-item.rating)} <span className="text-sm text-slate-600">{item.rating}/5</span></div>
      <p className="mt-4 whitespace-pre-wrap">{item.description}</p>
      {item.ticketId&&<p className="mt-3 text-sm">Related ticket: <a href={'/workspace/tickets/'+item.ticketId._id}>{item.ticketId.ticketNumber} · {item.ticketId.subject}</a></p>}
      {!!allFiles.length&&<div className="mt-4"><p className="text-sm font-semibold">Attachments</p><div className="mt-1 flex flex-wrap gap-2">{allFiles.map(file=><button className="rounded-lg border px-3 py-1.5 text-sm text-blue-700" key={file._id} onClick={()=>void openFile(file)}>{file.originalName}</button>)}</div></div>}
    </section>
    <section className="space-y-3"><h4 className="font-semibold">Conversation</h4>
      {!item.messages?.length?<p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">No replies yet.</p>:item.messages.map(entry=><article key={entry._id} className={'rounded-xl p-4 '+(entry.senderRole==='ADMIN'?'bg-blue-50':'bg-slate-50')}>
        <div className="flex flex-wrap justify-between gap-2 text-sm"><strong>{entry.senderName} <span className="font-normal text-slate-500">· {entry.senderRole==='ADMIN'?'Admin':'Customer'}</span></strong><time className="text-slate-500">{new Date(entry.createdAt).toLocaleString()}</time></div>
        <p className="mt-2 whitespace-pre-wrap">{entry.message}</p>{entry.attachments?.map(file=><button key={file._id} className="mt-2 mr-2 text-sm text-blue-700 underline" onClick={()=>void openFile(file)}>{file.originalName}</button>)}
      </article>)}
    </section>
    {item.status!=='RESOLVED'&&<form className="space-y-3 rounded-xl border bg-white p-4" onSubmit={send}>
      <label className="block font-medium">{admin?'Reply to customer':'Reply to Admin'}<textarea className="mt-1 w-full" rows={4} maxLength={4000} required value={message} onChange={e=>setMessage(e.target.value)}/></label>
      <label className="block text-sm">Attachments (optional)<input className="mt-1 block w-full" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={e=>setFiles(e.target.files)}/><small className="text-slate-500">Up to 3 files, 5 MB each.</small></label>
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}{notice&&<p role="status" className="text-sm text-green-700">{notice}</p>}
      <button className="primary !w-auto px-4" disabled={busy||!message.trim()}>{busy?'Sending…':'Send reply'}</button>
    </form>}
  </div>
}
