import {useEffect,useState,type FormEvent} from 'react'
import {Check,MessageCircle,Paperclip,Plus,Send,Trash2,UserPlus,X} from 'lucide-react'
import {api,errorText} from '../../services/api'
import {useLive} from '../../services/live'
import {Upload,uploadBody,type Attachment} from './Files'
import FilterDropdown from '../common/FilterDropdown'

type Person={_id:string,name:string,email?:string,departmentId?:{_id:string,name:string}}
type Member={agent:Person,status:string,reason?:string,invitedAt:string,respondedAt?:string,joinedAt?:string,completedAt?:string}
type CollaborationData={ticketId:string,primaryAssignee?:Person,collaborators:Member[],canManage:boolean,canDiscuss:boolean,currentStatus?:string}
type Candidate={_id:string,name:string,department:string,departmentName:string,status:string,onlineStatus:string,workload:number,limit:number,eligible:boolean,alreadyCollaborating:boolean}
type Message={_id:string,senderName:string,role:string,message:string,createdAt:string,attachments:Attachment[]}
type Note={_id:string,authorId:{_id:string,name:string,role:string},technicalFindings:string,investigationSteps:string,identifiedCause:string,suggestedNextAction:string,attachments:Attachment[],createdAt:string,updatedAt:string,history:{editorId:string,editorName?:string,editedAt:string}[]}
type Activity={_id:string,actorName:string,action:string,details?:string,timestamp:string}
const statuses=['INVITED','ACCEPTED','ACTIVE','COMPLETED','DECLINED','REMOVED']
const emptyNote={technicalFindings:'',investigationSteps:'',identifiedCause:'',suggestedNextAction:''}

function date(value?:string){return value?new Date(value).toLocaleString():'—'}
function initials(name:string){return name.split(/\s+/).map(part=>part[0]).join('').slice(0,2).toUpperCase()}

export default function Collaboration({ticketId,user,inviteRequest=0}:{ticketId:string,user:{id:string,role:string},inviteRequest?:number}){
  const path=`/tickets/${ticketId}/collaboration`
  const [data,setData]=useState<CollaborationData>(),[candidates,setCandidates]=useState<Candidate[]>([])
  const [messages,setMessages]=useState<Message[]>([]),[notes,setNotes]=useState<Note[]>([]),[activity,setActivity]=useState<Activity[]>([])
  const [contributions,setContributions]=useState<Record<string,number>>({})
  const [revision,reload]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
  const [showNotes,setShowNotes]=useState(false)
  const [dialog,setDialog]=useState(false),[search,setSearch]=useState(''),[department,setDepartment]=useState(''),[selected,setSelected]=useState<string[]>([]),[reason,setReason]=useState('')
  const [message,setMessage]=useState(''),[messageFiles,setMessageFiles]=useState<File[]>([]),[note,setNote]=useState(emptyNote),[noteFiles,setNoteFiles]=useState<File[]>([])
  const [editing,setEditing]=useState<string>(),[editNote,setEditNote]=useState(emptyNote),[editFiles,setEditFiles]=useState<File[]>([])
  function refresh(){reload(value=>value+1)}
  useEffect(()=>{if(inviteRequest>0)setDialog(true)},[inviteRequest])
  useLive('collaboration:invited',refresh);useLive('collaboration:accepted',refresh);useLive('collaboration:agent-added',refresh);useLive('collaboration:declined',refresh)
  useLive('collaboration:agent-removed',refresh);useLive('collaboration:message',refresh);useLive('collaboration:note-added',refresh)
  useLive('collaboration:completed',refresh);useLive('collaboration:updated',refresh)
  useEffect(()=>{
    let active=true
    setError('')
    api.get<CollaborationData>(path).then(async response=>{
      if(!active)return
      setData(response.data)
      if(response.data.canDiscuss){
        const [messageResult,noteResult,activityResult]=await Promise.all([
          api.get<{items:Message[]}>(path+'/messages'),api.get<{items:Note[]}>(path+'/notes'),
          api.get<{items:Activity[],contributions:{agentId:string,count:number}[]}>(path+'/activity')
        ])
        if(active){setMessages(messageResult.data.items);setNotes(noteResult.data.items);setActivity(activityResult.data.items);setContributions(Object.fromEntries(activityResult.data.contributions.map(item=>[item.agentId,item.count])))}
      }else{setMessages([]);setNotes([]);setActivity([]);setContributions({})}
    }).catch(error=>{if(active){if(error?.response?.status===404){setData(undefined);setMessages([]);setNotes([]);setActivity([])}setError(errorText(error))}})
    return()=>{active=false}
  },[path,revision])
  useEffect(()=>{
    if(!dialog||!data?.canManage)return
    const params=new URLSearchParams({search})
    if(department)params.set('departmentId',department)
    let active=true
    api.get<{items:Candidate[]}>(path+'/agents?'+params).then(response=>{if(active)setCandidates(response.data.items)}).catch(error=>{if(active)setError(errorText(error))})
    return()=>{active=false}
  },[dialog,search,department,path,data?.canManage])
  async function run(action:()=>Promise<unknown>,success:string){
    setBusy(true);setError('');setNotice('')
    try{await action();setNotice(success);refresh();return true}
    catch(error){setError(errorText(error));return false}finally{setBusy(false)}
  }
  async function invite(event:FormEvent){
    event.preventDefault()
    if(busy||!selected.length)return
    const agentIds=[...selected],count=selected.length
    setDialog(false);setBusy(true);setError('');setNotice('')
    try{
      await api.post(path+'/invitations',{agentIds,reason})
      setNotice(`${count} collaboration invitation${count===1?'':'s'} sent.`)
      setSelected([]);setReason('');refresh()
    }catch(error){setDialog(false);setNotice('');setError(errorText(error))}
    finally{setBusy(false)}
  }
  async function sendMessage(event:FormEvent){
    event.preventDefault()
    if(await run(()=>api.post(path+'/messages',uploadBody({message},messageFiles)),'Internal message posted.')){setMessage('');setMessageFiles([])}
  }
  async function saveNote(event:FormEvent){
    event.preventDefault()
    if(await run(()=>api.post(path+'/notes',uploadBody(note,noteFiles)),'Investigation note added.')){setNote(emptyNote);setNoteFiles([])}
  }
  async function updateNote(event:FormEvent){
    event.preventDefault();if(!editing)return
    if(await run(()=>api.patch(path+'/notes/'+editing,uploadBody(editNote,editFiles)),'Investigation note updated.')){setEditing(undefined);setEditNote(emptyNote);setEditFiles([])}
  }
  async function downloadNoteFile(noteId:string,file:Attachment){
    try{const response=await api.get(path+`/notes/${noteId}/attachments/${file._id}`,{responseType:'blob'});const url=URL.createObjectURL(response.data)
      const anchor=document.createElement('a');anchor.href=url;anchor.download=file.originalName;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}
    catch(error){setError(errorText(error))}
  }
  if(error&&!data)return <section className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Internal Collaboration</h3><p role="alert" className="mt-3 text-red-700">{error}</p></section>
  if(!data)return <section className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Internal Collaboration</h3><p className="mt-3 text-slate-500">Loading collaboration…</p></section>
  const primary=data.primaryAssignee
  const departments=[...new Map(candidates.map(agent=>[agent.department,agent.departmentName])).entries()]
  const own=data.collaborators.find(member=>member.agent._id===user.id)
  const activeMembers=data.collaborators.filter(member=>!['REMOVED','DECLINED'].includes(member.status))
  const canWrite=data.canDiscuss&&(!own||['ACCEPTED','ACTIVE'].includes(own.status))
  const allDone=activeMembers.length>0&&activeMembers.every(member=>member.status==='COMPLETED')
  return <section className="space-y-5 rounded-xl border bg-white p-5 md:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="flex items-center gap-2 text-lg font-semibold"><MessageCircle size={19} className="text-blue-700"/>Internal Collaboration</h3>
        <p className="mt-1 text-sm text-slate-600">Private investigation space for the primary assignee, invited agents, and administrators.</p></div>
      {data.canManage&&<button className="primary !w-auto px-3" disabled={busy} onClick={()=>{setDialog(true);setError('')}}><UserPlus size={16}/>Add collaborator</button>}
    </div>
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
    {notice&&<p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">{notice}</p>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="rounded-xl border bg-slate-50 p-4">
        <h4 className="mb-3 font-semibold">Primary assignee</h4>
        {primary?<div className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-blue-100 font-semibold text-blue-800">{initials(primary.name)}</span>
          <div className="min-w-0"><strong className="block truncate">{primary.name}</strong><span className="block text-sm text-slate-600">{primary.departmentId?.name??'No department'}</span><small className="!mt-0 text-slate-500">Coordinates investigation and owns resolution</small></div></div>
          :<p className="text-sm text-slate-600">No primary agent is assigned yet.</p>}
      </div>
      <div className="rounded-xl border p-4">
        <div className="mb-3 flex items-center justify-between gap-3"><h4 className="font-semibold">Collaborating agents</h4><span className="text-xs text-slate-500">{activeMembers.length} participating</span></div>
        {!data.collaborators.length?<p className="text-sm text-slate-600">No agents have been invited to collaborate.</p>:<div className="space-y-2">
          {data.collaborators.map(member=><div key={member.agent._id+'-'+member.invitedAt} className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white font-semibold text-blue-800">{initials(member.agent.name)}</span>
            <div className="min-w-32 flex-1"><strong>{member.agent.name}</strong><p className="text-xs text-slate-500">{member.agent.departmentId?.name??'No department'} · {member.status==='INVITED'?'Invited':'Joined'} {date(member.joinedAt??member.invitedAt)} · {contributions[member.agent._id]??0} contribution{contributions[member.agent._id]===1?'':'s'}</p>
              {member.reason&&<p className="mt-1 text-xs text-slate-600">Reason: {member.reason}</p>}</div>
            <span className={'rounded-full px-2.5 py-1 text-xs font-semibold '+(member.status==='COMPLETED'?'bg-green-100 text-green-800':member.status==='INVITED'?'bg-amber-100 text-amber-800':'bg-blue-50 text-blue-800')}>{member.status}</span>
            {data.canManage&&!['REMOVED','DECLINED'].includes(member.status)&&<button type="button" className="rounded-md p-2 text-red-700 hover:bg-red-50" aria-label={`Remove ${member.agent.name}`} disabled={busy}
              onClick={()=>void run(()=>api.delete(path+'/participants/'+member.agent._id),'Collaborator removed.') }><X size={17}/></button>}
          </div>)}
        </div>}
        {allDone&&<div className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-800"><strong>All collaborators completed their work.</strong> The primary assignee can continue the investigation or resolve the ticket.</div>}
      </div>
    </div>
    {own?.status==='INVITED'&&<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4">
      <div><strong>You are invited to collaborate.</strong><p className="text-sm text-slate-600">{own.reason||'Review this ticket and choose whether to participate.'}</p></div>
      <div className="flex gap-2"><button className="rounded-lg border bg-white px-3 py-2 font-semibold text-slate-700" disabled={busy} onClick={()=>void run(()=>api.post(path+`/invitations/${user.id}/respond`,{decision:'DECLINED'}),'Invitation declined.')}>Decline</button>
        <button className="primary !w-auto px-3" disabled={busy} onClick={()=>void run(()=>api.post(path+`/invitations/${user.id}/respond`,{decision:'ACCEPTED'}),'Invitation accepted.')}>Accept invitation</button></div>
    </div>}
    {own?.status==='ACCEPTED'&&<button className="primary !w-auto px-3" disabled={busy} onClick={()=>void run(()=>api.patch(path+`/participants/${user.id}/status`,{status:'ACTIVE'}),'Investigation started.')}>Start investigation</button>}
    {own?.status==='ACTIVE'&&<button className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 font-semibold text-green-800" disabled={busy} onClick={()=>void run(()=>api.patch(path+`/participants/${user.id}/status`,{status:'COMPLETED'}),'Investigation marked complete.')}>Mark my investigation complete</button>}
    {own?.status==='COMPLETED'&&<p className="text-sm font-semibold text-green-800">Your investigation is complete.</p>}
    {data.canDiscuss&&<>
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="space-y-4 rounded-xl border p-4">
          <div><h4 className="font-semibold">Private discussion</h4><p className="text-xs text-slate-500">Messages here are hidden from customers and unrelated agents.</p></div>
          {!messages.length?<p className="text-sm text-slate-500">No collaboration messages yet.</p>:<div className="max-h-96 space-y-3 overflow-y-auto">
            {messages.map(item=><article key={item._id} className="rounded-lg bg-blue-50 p-3"><div className="flex justify-between gap-2 text-sm"><strong>{item.senderName} <span className="font-normal text-xs text-slate-500">{item.role.replaceAll('_',' ')}</span></strong><time className="text-xs text-slate-500">{date(item.createdAt)}</time></div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800">{item.message}</p>
              {!!item.attachments?.length&&<div className="mt-2 space-y-1">{item.attachments.map(file=><a key={file._id} className="flex items-center gap-2 text-xs" href="#" onClick={async event=>{event.preventDefault();try{const response=await api.get(path+'/messages/'+item._id+'/attachments/'+file._id,{responseType:'blob'});const url=URL.createObjectURL(response.data);const anchor=document.createElement('a');anchor.href=url;anchor.download=file.originalName;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}catch(error){setError(errorText(error))}}}><Paperclip size={13}/>{file.originalName}</a>)}</div>}
            </article>)}
          </div>}
          {canWrite&&<form className="space-y-2 border-t pt-3" onSubmit={sendMessage}><textarea aria-label="Internal collaboration message" className="w-full" rows={3} required maxLength={4000} placeholder="Share an internal update…" value={message} onChange={event=>setMessage(event.target.value)}/>
            <Upload select={setMessageFiles} label="Attachments (optional)"/><button className="primary !w-auto px-3" disabled={busy||!message.trim()}><Send size={15}/>Send internal message</button></form>}
        </div>
        <div className="space-y-4 rounded-xl border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-semibold">Investigation notes</h4><p className="text-xs text-slate-500">Record technical findings and next steps for the support team.</p></div>
            <button type="button" className="rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50" aria-expanded={showNotes} onClick={()=>setShowNotes(true)}>View investigation notes{notes.length?` (${notes.length})`:''}</button></div>
          {canWrite&&<form className="space-y-2 rounded-lg bg-slate-50 p-3" onSubmit={saveNote}>
            <label>Technical findings<textarea className="mt-1 w-full" rows={2} required maxLength={4000} value={note.technicalFindings} onChange={event=>setNote({...note,technicalFindings:event.target.value})}/></label>
            <label>Investigation steps<textarea className="mt-1 w-full" rows={2} required maxLength={4000} value={note.investigationSteps} onChange={event=>setNote({...note,investigationSteps:event.target.value})}/></label>
            <div className="grid gap-2 sm:grid-cols-2"><label>Identified cause<textarea className="mt-1 w-full" rows={2} maxLength={2000} value={note.identifiedCause} onChange={event=>setNote({...note,identifiedCause:event.target.value})}/></label>
              <label>Suggested next action<textarea className="mt-1 w-full" rows={2} maxLength={2000} value={note.suggestedNextAction} onChange={event=>setNote({...note,suggestedNextAction:event.target.value})}/></label></div>
            <Upload select={setNoteFiles} label="Attachments (optional)"/><button className="primary !w-auto px-3" disabled={busy||!note.technicalFindings.trim()||!note.investigationSteps.trim()}><Plus size={15}/>Add investigation note</button>
          </form>}
        </div>
      </div>
      {showNotes&&<div className="fixed inset-0 z-[60] grid place-items-center bg-slate-900/50 p-4" onMouseDown={event=>{if(event.target===event.currentTarget){setShowNotes(false);setEditing(undefined)}}}>
        <section role="dialog" aria-modal="true" aria-labelledby="investigation-notes-title" className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-xl border bg-white p-5 shadow-xl sm:p-6" onMouseDown={event=>event.stopPropagation()}>
          <div className="mb-5 flex items-start justify-between gap-4 border-b pb-4"><div><h3 id="investigation-notes-title" className="text-xl font-semibold">Investigation notes</h3><p className="mt-1 text-sm text-slate-600">Technical findings and next steps recorded by the support team.</p></div>
            <button type="button" aria-label="Close investigation notes" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border text-slate-600 hover:bg-slate-50" onClick={()=>{setShowNotes(false);setEditing(undefined)}}><X size={19}/></button></div>
          {!notes.length?<p className="rounded-lg bg-slate-50 p-5 text-center text-slate-600">No investigation notes yet.</p>:<div className="space-y-4">
            {notes.map(item=><article key={item._id} className="rounded-xl border bg-white p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3"><div><strong className="text-base">{item.authorId.name}</strong><p className="mt-1 text-sm text-slate-500">Created {date(item.createdAt)}{item.updatedAt!==item.createdAt?' · edited':''}</p></div>
              {(user.role==='ADMIN'||user.id===item.authorId._id||data.primaryAssignee?._id===user.id)&&!editing&&<div className="flex gap-2"><button type="button" className="rounded-lg border border-blue-200 px-3 py-1.5 text-sm font-semibold text-blue-700 hover:bg-blue-50" onClick={()=>{setEditing(item._id);setEditNote({technicalFindings:item.technicalFindings,investigationSteps:item.investigationSteps,identifiedCause:item.identifiedCause,suggestedNextAction:item.suggestedNextAction})}}>Edit</button><button type="button" className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50" onClick={()=>void run(()=>api.delete(path+'/notes/'+item._id),'Investigation note deleted.')}>Delete</button></div>}</div>
              {editing===item._id?<form className="mt-4 space-y-3" onSubmit={updateNote}>{(['technicalFindings','investigationSteps','identifiedCause','suggestedNextAction'] as const).map((key,index)=><label key={key}>{['Technical findings','Investigation steps','Identified cause','Suggested next action'][index]}<textarea className="mt-1 w-full" rows={3} maxLength={index<2?4000:2000} required={index<2} value={editNote[key]} onChange={event=>setEditNote({...editNote,[key]:event.target.value})}/></label>)}
                <Upload select={setEditFiles} label="Add attachments (optional)"/><div className="flex flex-wrap gap-3"><button className="primary !w-auto px-4" disabled={busy}>Save changes</button><button type="button" className="rounded-lg border px-4 py-2" onClick={()=>setEditing(undefined)}>Cancel</button></div></form>:<>
                {!!item.history?.length&&<p className="mt-3 text-xs text-slate-500">Edited {item.history.length} time{item.history.length===1?'':'s'} · latest by {item.history[item.history.length-1]?.editorName??'a collaborator'}</p>}
                {[['Technical findings',item.technicalFindings],['Investigation steps',item.investigationSteps],['Identified cause',item.identifiedCause],['Suggested next action',item.suggestedNextAction]].map(([label,value])=>value&&<div className="mt-4" key={label}><h4 className="text-sm font-semibold text-slate-700">{label}</h4><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{value}</p></div>)}
                {!!item.attachments?.length&&<div className="mt-4"><h4 className="text-sm font-semibold text-slate-700">Attachments</h4><div className="mt-2 flex flex-wrap gap-2">{item.attachments.map(file=><button type="button" key={file._id} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 px-3 py-2 text-sm text-blue-700 hover:bg-blue-50" onClick={()=>void downloadNoteFile(item._id,file)}><Paperclip size={15}/>{file.originalName}</button>)}</div></div>}
              </>}
            </article>)}
          </div>}
        </section>
      </div>}
      {user.role==='ADMIN'&&<div className="rounded-xl border p-4"><h4 className="mb-3 font-semibold">Collaboration activity</h4>{activity.length?<ol className="space-y-3">{activity.slice().reverse().map(item=><li key={item._id} className="border-l-2 border-blue-200 pl-3"><strong className="text-sm">{item.actorName} · {item.action}</strong>{item.details&&<p className="text-sm text-slate-600">{item.details}</p>}<time className="text-xs text-slate-500">{date(item.timestamp)}</time></li>)}</ol>:<p className="text-sm text-slate-500">No collaboration activity yet.</p>}</div>}
    </>}
    {dialog&&<div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4" onMouseDown={event=>{if(event.target===event.currentTarget)setDialog(false)}}>
      <div role="dialog" aria-modal="true" aria-labelledby="collaboration-dialog-title" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3"><div><h3 id="collaboration-dialog-title" className="text-lg font-semibold">Add collaborators</h3><p className="text-sm text-slate-600">Select available agents below their ticket workload limit.</p></div><button aria-label="Close" onClick={()=>setDialog(false)}><X size={20}/></button></div>
        <form onSubmit={invite} className="space-y-4">
          <div className="flex flex-wrap gap-3"><input className="min-w-48 flex-1" type="search" aria-label="Search agents" placeholder="Search agents" maxLength={100} value={search} onChange={event=>setSearch(event.target.value)}/>
            <FilterDropdown label="Filter department" className="!w-auto" value={department} options={[{value:'',label:'All departments'},...departments.map(([value,label])=>({value,label}))]} onChange={setDepartment}/></div>
          <div className="max-h-72 space-y-2 overflow-y-auto">{candidates.map(agent=><label key={agent._id} className="flex items-center gap-3 rounded-lg border p-3 hover:border-blue-300">
            <input className="!h-4 !w-4" type="checkbox" checked={selected.includes(agent._id)} disabled={!agent.eligible||agent.alreadyCollaborating}
              onChange={event=>setSelected(old=>event.target.checked?[...old,agent._id]:old.filter(value=>value!==agent._id))}/>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-blue-50 font-semibold text-blue-800">{initials(agent.name)}</span>
            <span className="min-w-0 flex-1"><strong className="block">{agent.name}</strong><small className="!mt-0 text-slate-500">{agent.departmentName} · {agent.status} · {agent.onlineStatus} · {agent.workload} active tickets / {agent.limit}</small></span>
            {agent.alreadyCollaborating?<span className="text-xs text-slate-500">Already participating</span>:!agent.eligible?<span className="text-xs text-amber-700">Unavailable or at capacity</span>:<span className="text-xs text-green-700">Available</span>}
          </label>)}{!candidates.length&&<p className="p-5 text-center text-slate-500">No agents match this search.</p>}</div>
          <label>Reason for assistance (optional)<textarea className="mt-1 w-full" rows={2} maxLength={500} value={reason} onChange={event=>setReason(event.target.value)} placeholder="Describe the help needed"/></label>
          {!!selected.length&&<div className="flex flex-wrap items-center gap-2" aria-live="polite"><span className="text-sm text-slate-600">Selected:</span>{selected.map(agentId=>{
            const agent=candidates.find(item=>item._id===agentId)
            return <span key={agentId} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-sm text-blue-800">{agent?.name??'Agent'}<button type="button" aria-label={`Remove ${agent?.name??'agent'} from selection`} className="rounded-full p-0.5 hover:bg-blue-100" onClick={()=>setSelected(old=>old.filter(value=>value!==agentId))}><X size={13}/></button></span>
          })}</div>}
          <div className="flex justify-end gap-3"><button type="button" className="rounded-lg border px-4 py-2" onClick={()=>setDialog(false)}>Cancel</button><button className="primary !w-auto px-4" disabled={busy||!selected.length}><Send size={15}/>Send invitations</button></div>
        </form>
      </div>
    </div>}
  </section>
}
