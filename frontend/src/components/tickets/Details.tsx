import Assignment from '../admin/Assignment'
import {useTicketRoom} from '../../services/live'
import {lazy,Suspense,useEffect,useState,useRef} from 'react'
import {Link,useLocation,useNavigate} from 'react-router-dom'
import {useForm} from 'react-hook-form'
import {z} from 'zod'
import {api,errorText,type Account} from '../../services/api'
import {Downloads,Upload,uploadBody} from './Files'
import {Conversation,Feedback} from './Conversation'
import {Badge,date,type Options,type Ticket} from './Tickets'
import {ConfirmAction} from '../common/ConfirmAction'
import {RotateCcw,Trash2,UserPlus} from 'lucide-react'
import {IconAction} from '../common/IconAction'
const ProjectContext=lazy(()=>import('../../pages/Projects').then(module=>({default:module.ProjectContext})))
const Collaboration=lazy(()=>import('./Collaboration'))

type ChangeBody=Record<string,string|boolean>
type Confirmation={action:string,body:ChangeBody,version:number,label:string,description:string}

export default function Details({id,user,options}:{id:string,user:Account,options:Options}){
  const navigate=useNavigate()
  const sequence=useRef(0)
  const path='/tickets/'+id
  const [ticket,set]=useState<Ticket>()
  const [collaborationRequest,setCollaborationRequest]=useState({ticketId:'',version:0})

  const [error,fail]=useState('')
  const location=useLocation()
  const [notice,notify]=useState(location.state?.created?'Ticket created.':'')
  const [files,selectFiles]=useState<File[]>([])
  const [busy,wait]=useState(false)
  const [destructive,setDestructive]=useState<'delete'|'restore'|'cancel'>()
  const [confirmation,confirm]=useState<Confirmation>()
  const dialog=useRef<HTMLDialogElement>(null)
  const admin=user.role==='ADMIN'
  const customer=user.role==='CUSTOMER'
  const {register,handleSubmit,reset,formState:{errors,isDirty}}=useForm<Record<string,string>>({shouldUnregister:true})
  function revoked(){
    sequence.current++
    navigate('/workspace/tickets',{replace:true})
  }
  useTicketRoom(id,()=>{
    if(busy||confirmation)return
    if(isDirty||files.length){fail('This ticket may have changed. Refresh to load the latest version.');return}
    void refresh()
  },revoked)
  async function refresh(){
    const request=++sequence.current
    fail('')
    try{
      const result=await api.get(path)
      if(request!==sequence.current)return
      set(result.data);reset()
    }catch(e){fail(errorText(e))}
  }
  useEffect(()=>{setCollaborationRequest({ticketId:'',version:0})},[id])
  useEffect(()=>{
    refresh()

  },[id,admin])
  useEffect(()=>{
    const modal=dialog.current
    if(confirmation&&!modal?.open)modal?.showModal()
    if(!confirmation&&modal?.open)modal.close()
  },[confirmation])
  async function save(action:string,body:ChangeBody,version:number){
    if(!ticket||busy)return
    wait(true);fail('');notify('')
    confirm(undefined)
    try{
      const data={...body,version}
      await api.patch(path+'/'+action,action==='resolve'?uploadBody(data,files):data)
      selectFiles([])
      notify('Ticket updated.')
      await refresh()
    }catch(e){fail(errorText(e))}
    finally{wait(false)}
  }
  function change(action:string,body:ChangeBody,label:string,description:string){
    if(ticket&&!busy)confirm({action,body,version:ticket.version,label,description})
  }
  const feedback=<div aria-live="polite">{error?<small role="alert">{error} <button className="underline" onClick={()=>refresh()}>Refresh ticket</button></small>:notice&&<p className="text-green-700 py-2">{notice}</p>}</div>
  if(!ticket)return <><Link to="/workspace/tickets">← Tickets</Link>{feedback}{!error&&<p>Loading…</p>}</>
  const t=ticket
  const assigned=t.assignedAgentId?._id===user.id
  const collaborationAccess=admin||assigned||t.collaborators?.some(item=>item.agentId?._id===user.id)
  const hasCollaborators=t.collaborators?.some(item=>!['DECLINED','REMOVED'].includes(item.status))??false
  const collaborationOpen=admin||assigned?hasCollaborators||collaborationRequest.ticketId===id:collaborationAccess
  const active=!t.deletedAt&&!['RESOLVED','CLOSED','CANCELLED'].includes(t.status)
  const reassign=!!t.assignedAgentId
  const status=(value:string,label:string,description:string)=><button className="primary" onClick={()=>change('status',{status:value},label,description)}>{label}</button>
  function field(key:string,label:string,max:number){
    return <label>{label}<textarea rows={2} {...register(key,{validate:v=>z.string().trim().min(1).max(max).safeParse(v).success||'Enter 1–'+max+' characters'})}/>
      {errors[key]&&<small>{errors[key]?.message}</small>}</label>
  }
  return <div className="space-y-4 break-words">
    <Link to={t.deletedAt?'/workspace/tickets?deleted=true':'/workspace/tickets'}>← {t.deletedAt?'Deleted tickets':'Tickets'}</Link>
    <div className="flex gap-3 items-center flex-wrap"><strong>{t.ticketNumber}</strong><Badge value={t.status}/><Badge value={t.priority}/></div>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="min-w-0 flex-1">{t.subject}</h2>
      {(admin||assigned)&&<button type="button" className="primary !w-auto shrink-0 px-3" onClick={()=>setCollaborationRequest(current=>({ticketId:id,version:current.version+1}))}><UserPlus size={16}/>Add collaborator</button>}</div>{feedback}
    {t.deletedAt&&<p className="rounded-lg bg-red-50 p-3 text-red-800">Deleted {date(t.deletedAt)} · Read-only history</p>}
    {destructive&&<ConfirmAction
      title={(destructive==='restore'?'Restore ':destructive==='cancel'?'Cancel ':'Delete ')+t.ticketNumber+'?'}
      impact={destructive==='cancel'?'This stops support work and keeps the ticket and conversation in your history.':
        destructive==='restore'?'This returns the ticket to the queue with its previous status and assignment.':
          'This removes the ticket from queues and reports. Admins can still view its history and restore it.'}
      label={destructive==='restore'?'Restore':destructive==='cancel'?'Cancel ticket':'Delete'}
      confirm={()=>destructive==='delete'?api.delete(path,{data:{version:t.version}}):
        api.patch(path+'/'+destructive,{version:t.version})}
      close={()=>setDestructive(undefined)}
      done={()=>{
        setDestructive(undefined)
        notify(destructive==='delete'?'Ticket moved to deleted tickets.':destructive==='cancel'?'Ticket cancelled.':'Ticket restored.')
        void refresh()
      }}/>
    }
    <dialog ref={dialog} aria-labelledby="ticket-action-title" onCancel={()=>confirm(undefined)}
      className="m-auto w-11/12 max-w-md rounded-xl border bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/50">
      {confirmation&&<>
        <h3 id="ticket-action-title" className="text-lg font-semibold">{confirmation.label}</h3>
        <p className="mt-1 text-xs text-slate-500">{t.ticketNumber}</p>
        <p className="mt-3 text-sm">{confirmation.description}</p>
        {confirmation.action==='resolve'&&<blockquote className="mt-3 max-h-36 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm">
          {confirmation.body.summary}
        </blockquote>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" className="rounded-lg border px-4 py-2" onClick={()=>confirm(undefined)}>Cancel</button>
          <button type="button" className="primary !w-auto px-4"
            onClick={()=>void save(confirmation.action,confirmation.body,confirmation.version)}>{confirmation.label}</button>
        </div>
      </>}
    </dialog>
    <div className="grid xl:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
      <div className="space-y-5 min-w-0">
        <div className="rounded-xl bg-white border p-6"><h3 className="font-semibold mb-3">Issue description</h3><div className="whitespace-pre-wrap">{t.description}</div></div>
        {collaborationOpen&&<Suspense fallback={<div className="rounded-xl border bg-white p-5 text-slate-500">Loading internal collaboration…</div>}><Collaboration key={id} ticketId={id} user={{id:user.id,role:user.role}} inviteRequest={collaborationRequest.ticketId===id?collaborationRequest.version:0}/></Suspense>}
        {t.projectId&&<Suspense fallback={<p>Loading project…</p>}>
          <ProjectContext id={t.projectId._id} componentId={t.projectComponentId} versionId={t.projectVersionId} hideRelatedTickets={admin}/>
        </Suspense>}
        {!!t.attachments?.length&&<div className="bg-white rounded-xl border p-5"><strong>Ticket and resolution files</strong>
          <Downloads path={path} files={t.attachments} removable={file=>customer&&active&&t.status==='OPEN'&&!reassign&&file.uploadedBy===user.id} removed={()=>void refresh()}/>
        </div>}
        {t.resolutionDetails?.summary&&<div className="rounded-xl bg-white border p-6 whitespace-pre-wrap"><strong>{active?'Previous resolution':'Resolution'}</strong>
          <p>{t.resolutionDetails.summary}</p>{!customer&&<><h4>Root cause</h4><p>{t.resolutionDetails.rootCause}</p><h4>Troubleshooting steps</h4><p>{t.resolutionDetails.steps}</p></>}</div>}
        <Conversation path={path} customer={customer} canPost={customer||assigned||admin}
          privateNotes={admin}
          scrollHistory={user.role==='SUPPORT_AGENT'}
          closed={Boolean(t.deletedAt)||['CLOSED','CANCELLED'].includes(t.status)}
          removable={active&&(customer&&t.status==='OPEN'&&!reassign||assigned)?user.id:undefined}/>
        {t.status==='CLOSED'&&<Feedback path={path} customer={customer}/>}
        <div className="rounded-xl bg-white border p-6"><h3 className="font-semibold mb-4">Activity history</h3>
          {t.history.slice().reverse().map(e=><div className="border-l-2 pl-4 pb-4" key={e._id}>
            <strong>{e.action}</strong> {e.oldValue&&e.oldValue.replaceAll('_',' ')+' → '}{e.newValue.replaceAll('_',' ')}
            {e.reason&&<p>{e.reason}</p>}<p className="text-xs">{e.actor} · {date(e.timestamp)}</p></div>)}</div>
      </div>
      <div className="rounded-xl bg-white border p-5 space-y-4 min-w-0">
        <h3 className="font-semibold">Ticket details</h3>
        {Object.entries({Company:t.companyId.companyName,Customer:t.customerId.name,Project:t.projectId?.projectName||t.projectName,
          Category:t.category,'Issue type':t.issueType,Department:t.departmentId?.name,Agent:t.assignedAgentId?.name||'Pending assignment',
          Assignment:t.assignmentType|| (reassign?'Manual':'Pending'),'Assigned at':t.assignedAt&&date(t.assignedAt),
          Created:date(t.createdAt),'First response due':date(t.responseDeadline)}).map(([key,v])=><div key={key}><p className="text-xs">{key}</p>{v||'—'}</div>)}
        <fieldset disabled={busy} className="space-y-4">
          {admin&&active&&<>
            <Assignment key={t.version} id={id} department={t.departmentId?._id} reassign={reassign} submit={body=>void save(reassign?'reassign':'assign',body,t.version)}/>
            <form className="space-y-3" onSubmit={e=>{e.preventDefault();change('priority',{priority:String(new FormData(e.currentTarget).get('priority'))},'Change priority','Update the priority and recalculate the applicable deadlines.')}}>
              <label>New priority<select required name="priority" key={t.priority}><option value="">Select priority</option>{options.priorities.filter(v=>v!==t.priority).map(v=><option key={v}>{v}</option>)}</select></label>
              <button className="primary">Change priority</button>
            </form>
          </>}
          {admin&&active&&<form className="space-y-3" onSubmit={e=>{
            e.preventDefault()
            const reason=String(new FormData(e.currentTarget).get('reason')).trim()
            if(!reason){fail('Enter an escalation reason.');return}
            change('escalate',{reason},'Escalate ticket','Record the escalation and notify the relevant ticket participants.')
          }}>
            <label>Escalation reason<textarea name="reason" rows={2} required maxLength={500}/></label>
            <button className="w-full border border-orange-300 text-orange-800 p-2 rounded-lg">Escalate ticket</button>
          </form>}
          {assigned&&active&&['ASSIGNED','REOPENED','WAITING_FOR_CUSTOMER'].includes(t.status)&&status('IN_PROGRESS',t.status==='ASSIGNED'?'Accept assignment':'Resume work','Move this ticket to In progress.')}
          {assigned&&active&&t.status==='IN_PROGRESS'&&<>
            {status('WAITING_FOR_CUSTOMER','Wait for customer','Use this after asking the customer for details, logs, or confirmation. When they reply, select Resume work. Current SLA deadlines still apply.')}
            <form className="space-y-3" onSubmit={handleSubmit(v=>change('resolve',v,'Resolve ticket','Publish the resolution and any optional supporting evidence for the customer to review.'))}>
              {field('rootCause','Root cause',1200)}{field('steps','Troubleshooting steps',2400)}{field('summary','Public resolution',1800)}
              <Upload select={selectFiles} label="Supporting evidence (optional)"/>
              <button className="primary">Resolve ticket</button>
            </form>
          </>}
          {customer&&t.status==='RESOLVED'&&status('CLOSED','Confirm resolution and close','Close this ticket and make the conversation read-only.')}
          {!t.deletedAt&&(customer&&t.status==='RESOLVED'||admin&&['RESOLVED','CLOSED'].includes(t.status))&&<form onSubmit={handleSubmit(v=>change('reopen',v,'Reopen ticket','Return this ticket to the support queue for follow-up.'))}>
            {field('reason','Reopening reason',500)}<button className="primary">Reopen ticket</button></form>}
          {admin&&<IconAction label={t.deletedAt?'Restore ticket':'Delete ticket'} icon={t.deletedAt?RotateCcw:Trash2} tone={t.deletedAt?'blue':'red'} onClick={()=>setDestructive(t.deletedAt?'restore':'delete')}/>}
          {customer&&['OPEN','ASSIGNED'].includes(t.status)&&!t.firstResponseAt&&
            <button className="block font-semibold text-red-700" onClick={()=>setDestructive('cancel')}>Cancel ticket</button>}
        </fieldset>
      </div>
    </div>
  </div>
}



