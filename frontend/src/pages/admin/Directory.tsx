import {lazy,Suspense} from 'react'
import {LayoutDashboard,Clock3,BookOpen,ChartColumn,FolderKanban,MessageSquareText,ClipboardList} from 'lucide-react'
const Overview=lazy(()=>import('../Overview'))
const Knowledge=lazy(()=>import('../Knowledge'))
const Monitor=lazy(()=>import('../Monitor'))
const Projects=lazy(()=>import('../Projects'))
const Feedback=lazy(()=>import('../Feedback'))
const CustomerRequests=lazy(()=>import('../CustomerRequests'))
const Availability=lazy(()=>import('../../components/agent/Availability').then(module=>({default:module.Availability})))
const CustomerFeedback=lazy(()=>import('../CustomerFeedback'))
const Profile=lazy(()=>import('../Profile'))
import {useState,useEffect} from 'react'
import {NavLink,Navigate,useParams,useSearchParams,Link} from 'react-router-dom'
import {LogOut,Plus,Search,Pencil,PauseCircle,FolderPlus,Trash2,CheckCircle2,XCircle,RotateCcw,ChevronLeft,ChevronRight,Ticket,Menu,X,UserRound} from 'lucide-react'
import {api,errorText,type Account} from '../../services/api'
import {sections,labels,display,type Section,type Entry} from './fields'
const Tickets=lazy(()=>import('../../components/tickets/Tickets'))
import LiveAlerts from '../../components/notifications/LiveAlerts'
import {useLive,usePresence} from '../../services/live'
const Editor=lazy(()=>import('./Editor'))
const ConfirmAction=lazy(()=>import('../../components/common/ConfirmAction').then(module=>({default:module.ConfirmAction})))
import {useResource} from '../../hooks/useResource'
import {IconAction} from '../../components/common/IconAction'
import FilterDropdown from '../../components/common/FilterDropdown'

export default function Directory({user,leave}:{user:Account,leave:()=>void}){
  const {states,connected}=usePresence(user.role!=='CUSTOMER')
  const [drawer,toggle]=useState(false)
  const {resource}=useParams()
  const admin=user.role==='ADMIN'
  const requestSummary=useResource<{summary:{pending:number}}>(admin?'/customers/requests?limit=1':undefined)
  const feedbackSummary=useResource<{total:number}>(admin?'/customer-feedback?status=NEW&limit=1':undefined)
  useLive('directory:updated',requestSummary.reload)
  useLive('directory:updated',feedbackSummary.reload)
  const links:Section[]=admin?(Object.keys(sections) as Section[]).filter(key=>key!=='projects'):[]
  const staff=user.role!=='CUSTOMER'
  const pages=[
    {key:'overview',label:'Overview',icon:LayoutDashboard,page:<Overview reports={false} user={user}/>},
    ...(admin?[{key:'customer-requests',label:'Customer Requests',icon:ClipboardList,page:<CustomerRequests pendingCount={requestSummary.data?.summary.pending??0}/>}]:[]),
    {key:'tickets',label:'Tickets',icon:Ticket,page:<Tickets user={user}/>},
    {key:'projects',label:'Projects',icon:FolderKanban,page:<Projects user={user}/>},
    ...(staff?[
      {key:'sla',label:'SLA monitoring',icon:Clock3,page:<Monitor admin={admin}/>}
    ]:[]),
    {key:'knowledge',label:'Knowledge base',icon:BookOpen,page:<Knowledge user={user}/>},
    ...(user.role==='CUSTOMER'?[{key:'feedback',label:'Feedback',icon:MessageSquareText,page:<CustomerFeedback/>}]:[]),
    ...(admin?[{key:'feedback',label:'Feedback',icon:MessageSquareText,page:<Feedback/>}]:[]),
    ...(user.role!=='ADMIN'?[{key:'profile',label:'My Profile',icon:UserRound,page:<Profile user={user}/>}]:[]),
    ...(admin?[{key:'reports',label:'Reports',icon:ChartColumn,page:<Overview reports user={user}/>}]:[])
  ]
  const adminMenu:Array<{section:string}|{key:string}> = [
    {key:'overview'},
    {section:'Customer Management'},{key:'customer-requests'},{key:'customers'},{key:'companies'},{key:'projects'},
    {section:'Support Operations'},{key:'agents'},{key:'departments'},{key:'tickets'},{key:'sla'},
    {section:'Knowledge & Communication'},{key:'knowledge'},{key:'feedback'},{key:'reports'}
  ]
  function adminLink(key:string){
    const page=pages.find(item=>item.key===key)
    const entry=page??sections[key as Section]
    if(!entry)return null
    const Icon=entry.icon
    return <NavLink key={key} to={'/workspace/'+key} onClick={()=>toggle(false)} className={'flex gap-3 items-center rounded-lg p-3 mb-1 font-medium text-white hover:no-underline '+(resource===key?'bg-blue-600':'hover:bg-white/10')}>
      <Icon size={18}/><span className="flex-1">{entry.label}</span>
      {key==='customer-requests'&&!!requestSummary.data?.summary.pending&&<span className="rounded-full bg-amber-300 px-2 py-0.5 text-xs font-bold text-amber-950">{requestSummary.data.summary.pending}</span>}
      {key==='feedback'&&!!feedbackSummary.data?.total&&<span className="rounded-full bg-amber-300 px-2 py-0.5 text-xs font-bold text-amber-950">{feedbackSummary.data.total}</span>}
    </NavLink>
  }
  const selected=pages.find(p=>p.key===resource)
  if(!selected&&!links.includes(resource as Section))return <Navigate replace to="/workspace/overview"/>
  const current=resource as Section
  return <div className="portal min-h-screen lg:pl-60">
    {drawer&&<button aria-label="Close navigation" className="fixed inset-0 bg-slate-900/40 z-10 lg:hidden" onClick={()=>toggle(false)}/>}
    <nav className={'fixed left-0 inset-y-0 z-20 flex h-dvh w-60 flex-col overflow-hidden bg-[#142B4A] text-white px-4 py-6 lg:flex '+(drawer?'flex':'hidden')}>
      <div className="brand !text-lg px-2"><img src="/caliberconnect-mark.svg" alt="" aria-hidden="true"/>Caliber InterConnect</div>
      <div className="sidebar-scroll mt-4 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 [scrollbar-color:rgba(148,163,184,.55)_transparent] [scrollbar-width:thin]">
        {admin?<div className="mt-2">{adminMenu.map((item,index)=>'section'in item?
          <div key={item.section} className={(index?'mt-5':'mt-4')+' mb-2 px-3 text-xs uppercase tracking-widest text-blue-200'}>{item.section}</div>:adminLink(item.key))}</div>:<>
          <div className="mt-6 mb-3 px-3 text-xs uppercase tracking-widest text-blue-200">{user.role==='CUSTOMER'?'Customer portal':'Support agent'}</div>
          {pages.map(({key,label,icon:Icon})=><NavLink key={key} to={'/workspace/'+key} onClick={()=>toggle(false)} className={'flex gap-3 items-center rounded-lg p-3 mb-1 font-medium text-white hover:no-underline '+(resource===key?'bg-blue-600':'hover:bg-white/10')}><Icon size={18}/><span className="flex-1">{label}</span>{key==='customer-requests'&&!!requestSummary.data?.summary.pending&&<span className="rounded-full bg-amber-300 px-2 py-0.5 text-xs font-bold text-amber-950">{requestSummary.data.summary.pending}</span>}{key==='feedback'&&!!feedbackSummary.data?.total&&<span className="rounded-full bg-amber-300 px-2 py-0.5 text-xs font-bold text-amber-950">{feedbackSummary.data.total}</span>}</NavLink>)}
        </>}
      </div>
      <div className="shrink-0 border-t border-white/20 pt-5 px-2">{user.role==='SUPPORT_AGENT'&&<Availability current={connected?states[user.id]:undefined}/>}<strong>{user.name}</strong><div className="text-xs text-blue-200 truncate">{user.email}</div>
        <button onClick={leave} className="flex gap-2 mt-5 items-center"><LogOut size={16}/>Sign out</button></div>
    </nav>
    <header className="bg-white border-b flex items-center gap-3 h-16 px-5 md:px-8">
      <button className="lg:hidden" onClick={()=>toggle(true)} aria-label="Open navigation"><Menu/></button>
      <span className="text-slate-500">{admin?'Admin':user.role==='CUSTOMER'?'Customer':'Agent'}</span><ChevronRight size={14}/>{selected?.label??sections[current].label}
      <div className="ml-auto"><LiveAlerts/></div>
      <span className="rounded-full bg-blue-50 text-blue-700 font-semibold p-2 w-10 text-center">{user.name.slice(0,2).toUpperCase()}</span>
    </header>
    {selected?<div className={'main-scroll '+(resource==="tickets"?"":"p-5 md:p-8 max-w-[1600px] mx-auto space-y-5 break-words")}><Suspense fallback={<p className="p-5 text-slate-500">Loading…</p>}>{selected.page}</Suspense></div>:<Listing key={current} resource={current} admin={admin} online={connected?states:undefined}/>}
  </div>
}

type CustomerProject={_id:string,projectName:string,projectKey?:string}

function EmailAddress({email}:{email:string}){
  const [local,domain,...rest]=email.split('@')
  return <span className="customer-email">{domain===undefined?email:<><span>{local}@</span><span className="customer-email-domain">{[domain,...rest].join('@')}</span></>}</span>
}

function CustomerProjects({projects}:{projects?:CustomerProject[]}){
  if(!projects?.length)return <span className="text-slate-500">No projects selected</span>
  return <ul className="space-y-1">
    {projects.map(project=><li key={project._id}><Link to={'/workspace/projects/'+project._id}>{project.projectName}</Link></li>)}
  </ul>
}

function Listing({resource,admin,online}:{resource:Section,admin:boolean,online?:Record<string,string>}){
  const [params]=useSearchParams()
  const departmentId=resource==='agents'?params.get('departmentId')||undefined:undefined
  const [search,query]=useState('')
  const [active,filter]=useState('')
  const [approval,filterApproval]=useState(params.get('approvalStatus')||'')
  const [page,go]=useState(1)
  const [revision,reload]=useState(0)
  const roster=useResource<{departments?:{departmentId:string,name:string,description?:string,agents:number,
    available:number,busy:number,unavailable:number,active:number,unassigned?:number}[]}>(resource==='agents'?'/overview':'/'+resource+'?limit=1')
  const updateCounts=()=>{if(resource==='departments'||resource==='agents')reload(n=>n+1);if(resource==='agents')roster.reload()}
  useLive('agent:availabilityChanged',updateCounts)
  useLive('ticket:created',updateCounts)
  useLive('ticket:updated',updateCounts)
  const [records,set]=useState<{items:Entry[],total:number}>()
  const [editing,edit]=useState<Entry|null|undefined>()
  const [expandedTeams,setExpandedTeams]=useState<Set<string>>(()=>new Set())
  const [removal,remove]=useState<Entry>()
  const [error,fail]=useState('')
  const [notice,notify]=useState('')
  const [decision,chooseDecision]=useState<{item:Entry,action:'APPROVE'|'REJECT'|'SUSPEND'|'REACTIVATE'}>()
  const [reason,setReason]=useState('')
  const [decisionBusy,setDecisionBusy]=useState(false)
  const [decisionError,setDecisionError]=useState('')
  const {fields:base,label,icon:Icon}=sections[resource]
  const fields=resource==='agents'?base.filter(field=>!['availability','totalTickets','skills','isActive'].includes(field)):
    resource==='customers'?[...base,'phone','createdAt','approvalStatus','projects']:
    resource==='departments'?base.filter(field=>field!=='isActive'):base
  const dateOnly=(value:unknown)=>{
    if(!value)return '—'
    const date=new Date(String(value))
    return Number.isNaN(date.getTime())?'—':new Intl.DateTimeFormat(undefined,{year:'numeric',month:'2-digit',day:'2-digit'}).format(date)
  }
  useLive('project:updated',()=>{if(resource==='customers')reload(n=>n+1)})
  useLive('directory:updated',()=>reload(n=>n+1))
  useEffect(()=>{
    const controller=new AbortController()
    set(undefined);fail('')
    const timer=setTimeout(()=>{
      api.get('/'+resource,{params:{search,page,departmentId,active:active||undefined,approvalStatus:approval||undefined},signal:controller.signal})
        .then(r=>{if(!controller.signal.aborted)set(r.data)})
        .catch(e=>{if(!controller.signal.aborted)fail(errorText(e))})
    },200)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[resource,search,page,active,approval,revision,departmentId])
  async function decide(item:Entry,action:'APPROVE'|'REJECT'|'SUSPEND'|'REACTIVATE'){
    chooseDecision({item,action});setReason('');setDecisionError('')
  }
  async function submitDecision(){
    if(!decision||decisionBusy)return
    if(decision.action==='REJECT'&&!reason.trim()){setDecisionError('Enter a reason for rejecting this registration.');return}
    setDecisionBusy(true);setDecisionError('')
    try{
      await api.patch('/customers/'+decision.item._id+'/approval',{action:decision.action,reason:reason.trim()||undefined})
      chooseDecision(undefined);notify('Customer status updated.');reload(n=>n+1)
    }catch(e){setDecisionError(errorText(e))}finally{setDecisionBusy(false)}
  }
  function table(items:Entry[]){
    return <div className={resource==='customers'||resource==='agents'?'overflow-x-hidden':'overflow-x-auto'}><table className={'text-left '+(resource==='customers'?'customer-list-table w-full':resource==='agents'?'agent-list-table w-full':'directory-centered-table')}><thead><tr>{fields.map(k=><th key={k}>{k==='presence'?'Presence':labels[k]}</th>)}{admin&&<th className={resource==='customers'?'w-[210px] min-w-[210px]':resource==='agents'?'w-[112px] min-w-[112px]':'w-auto'}>Actions</th>}</tr></thead>
      <tbody>{items.map(item=><tr key={item._id} className="hover:bg-blue-50/30">{fields.map(k=><td key={k}>
        {k==='approvalStatus'?<span className={'inline-flex min-w-max whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold '+({PENDING:'bg-amber-100 text-amber-800',APPROVED:'bg-green-100 text-green-800',REJECTED:'bg-red-100 text-red-800',SUSPENDED:'bg-slate-200 text-slate-700'}[String(item.approvalStatus)]||'')}>{String(item.approvalStatus||'APPROVED').toLowerCase().replace(/^./,letter=>letter.toUpperCase())}</span>:
          k==='createdAt'?dateOnly(item[k]):
          k==='email'?<EmailAddress email={String(item[k]??'')}/>:
          k==='projects'?<CustomerProjects projects={item.projects as CustomerProject[]|undefined}/>:
          k==='onLeave'?(item.onLeave?'Yes':'No'):k==='presence'?(!online?'Unknown':online[item._id]&&online[item._id]!=='Offline'?<strong className="text-green-700">Online</strong>:'Offline'):display(item[k])||'—'}
      </td>)}{admin&&<td className="align-middle">{resource==='customers'?<div className="flex min-w-[188px] flex-nowrap items-center gap-3 py-1">
        {item.approvalStatus==='PENDING'?<><IconAction label="Approve" icon={CheckCircle2} tone="green" onClick={()=>void decide(item,'APPROVE')}/><IconAction label="Reject" icon={XCircle} tone="amber" onClick={()=>void decide(item,'REJECT')}/></>:item.approvalStatus==='SUSPENDED'?<IconAction label="Reactivate" icon={RotateCcw} tone="green" onClick={()=>void decide(item,'REACTIVATE')}/>:<IconAction label="Suspend" icon={PauseCircle} tone="amber" onClick={()=>void decide(item,'SUSPEND')}/>}
        <IconAction label="Edit" icon={Pencil} onClick={()=>edit(item)}/>
        <IconAction label="Add Project" icon={FolderPlus} tone="neutral" onClick={()=>edit(item)}/>
        <IconAction label="Delete" icon={Trash2} tone="red" onClick={()=>remove(item)}/>
      </div>:<div className={resource==='agents'?'flex min-w-0 flex-nowrap items-center justify-center gap-3 py-1':'flex min-w-[220px] flex-wrap items-center justify-center gap-2 py-1'}>
        <IconAction label="Edit" icon={Pencil} onClick={()=>edit(item)}/>
        {resource==='departments'&&<Link className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-100" to={'/workspace/agents?departmentId='+item._id+'&team='+encodeURIComponent(item.name||'')}>View agents</Link>}
        <IconAction label="Delete" icon={Trash2} tone="red" onClick={()=>remove(item)}/>
      </div>}</td>}</tr>)}</tbody>
    </table></div>
  }
  const groups=roster.data?.departments?.filter(team=>!departmentId||team.departmentId===departmentId)??[]
  return <div className="p-5 md:p-8 max-w-[1600px] mx-auto">
    <div className="flex items-center justify-between mb-6"><h2>{label}</h2>
      {admin&&<button className="primary !w-auto px-4" onClick={()=>edit(null)}><Plus size={17}/>Add new</button>}</div>
    {departmentId&&<div className="mb-4 rounded-lg bg-blue-50 p-4">
      <strong>{params.get('team')||'Department'} members</strong>
      <p>Edit a member to transfer or remove them. To add an existing agent, open all agents and edit their department.</p>
      <Link className="text-blue-700" onClick={()=>{go(1);query('');filter('')}} to="/workspace/agents">View all agents</Link>
    </div>}
    {notice&&<div className="flex justify-between text-green-800 p-3 bg-green-50 mb-4" role="status">{notice}<button aria-label="Dismiss" onClick={()=>notify('')}><X size={17}/></button></div>}
    <div className="bg-white rounded-xl border border-[#E5EAF1] overflow-hidden">
      <div className="flex justify-between gap-3 flex-wrap p-4"><div className="relative w-full max-w-xs"><Search size={17} className="absolute left-3 top-3.5 text-slate-400"/>
        <input aria-label="Search" type="search" maxLength={100} placeholder={'Search '+label.toLowerCase()} className="pl-10" value={search} onChange={e=>{query(e.target.value);go(1)}}/></div>
        {resource==='customers'?<FilterDropdown label="Filter by account status" className="!w-auto ml-auto" value={approval} options={[{value:'',label:'All customer statuses'},{value:'APPROVED',label:'APPROVED'},{value:'SUSPENDED',label:'SUSPENDED'}]} onChange={value=>{filterApproval(value);go(1)}}/>:fields.includes('isActive')&&<FilterDropdown label="Filter by status" className="!w-auto ml-auto" value={active} options={[{value:'',label:'All statuses'},{value:'true',label:'Active'},{value:'false',label:'Inactive'}]} onChange={value=>{filter(value);go(1)}}/>}
      </div>
      {error?<div role="alert" className="p-8 text-red-700">{error} <button className="underline" onClick={()=>reload(n=>n+1)}>Retry</button></div>:
      !records?<div aria-label="Loading" className="h-28 animate-pulse bg-slate-50"/>:
      resource==='agents'&&groups.length>0?<div className="space-y-3 px-4 pb-4">
        {groups.map(team=>{
          const members=records.items.filter(agent=>((agent.departmentId as Entry)?._id??'null')===team.departmentId)
          if(team.departmentId==='null')return members.length?<div key="unassigned">{table(members)}</div>:null
          return <details className="rounded-lg border" key={team.departmentId} open={!!departmentId||expandedTeams.has(team.departmentId)} onToggle={event=>{
            const isOpen=event.currentTarget.open
            setExpandedTeams(previous=>{if(previous.has(team.departmentId)===isOpen)return previous
              const next=new Set(previous);if(isOpen)next.add(team.departmentId);else next.delete(team.departmentId);return next})
          }}>
            <summary className="cursor-pointer px-4 py-3"><strong>{team.name}</strong>
              {team.description&&<p>{team.description}</p>}
            </summary>
            {members.length?table(members):<p className="px-4 pb-3">No matching agents on this page.</p>}
            {!departmentId&&team.departmentId!=='null'&&<Link className="block px-4 pb-3" to={'/workspace/agents?departmentId='+team.departmentId+'&team='+encodeURIComponent(team.name)}>View department members</Link>}
          </details>
        })}
      </div>:!records.items.length?<div className="text-center py-14"><Icon size={30} className="mx-auto mb-2 text-slate-400"/><strong>No {label.toLowerCase()} found</strong></div>:table(records.items)}
      {records&&<div className="flex gap-3 border-t p-4 items-center text-slate-500 text-sm">
        <span className="mr-auto">{records.total} records</span>
        <button aria-label="Previous page" disabled={page===1} onClick={()=>go(page-1)}><ChevronLeft size={18}/></button>
        {page} / {Math.max(1,Math.ceil(records.total/10))}
        <button aria-label="Next page" disabled={page*10>=records.total} onClick={()=>go(page+1)}><ChevronRight size={18}/></button>
      </div>}
    </div>
    {editing!==undefined&&<Editor resource={resource} item={editing??undefined} close={()=>edit(undefined)} saved={values=>{
      if(resource==='agents'){
        const teamId=String(values.departmentId??'null')
        setExpandedTeams(previous=>new Set([...previous,teamId]))
      }
      edit(undefined);notify('Changes saved.');reload(n=>n+1);roster.reload();if(resource!=='agents'||!editing)go(1)
    }}/>}
    {decision&&<dialog open className="fixed inset-0 z-50 m-auto w-11/12 max-w-md rounded-xl border bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/50" aria-label="Confirm customer status change">
      <h3 className="text-lg font-semibold">{({APPROVE:'Approve customer registration',REJECT:'Reject customer registration',SUSPEND:'Suspend customer account',REACTIVATE:'Reactivate customer account'})[decision.action]}</h3>
      <p className="mt-2">{String(decision.item.name)} · {String(decision.item.email)}</p>
      {decision.action==='REJECT'&&<label className="mt-4 block">Reason<textarea className="mt-1 w-full" rows={3} maxLength={500} value={reason} onChange={event=>setReason(event.target.value)} required/></label>}
      {decisionError&&<p role="alert" className="mt-3 text-red-700">{decisionError}</p>}
      <div className="mt-5 flex justify-end gap-3"><button type="button" className="rounded-lg border px-4 py-2" disabled={decisionBusy} onClick={()=>chooseDecision(undefined)}>Cancel</button>
        <button type="button" className="primary !w-auto px-4" disabled={decisionBusy} onClick={()=>void submitDecision()}>{decisionBusy?'Saving…':decision.action==='REJECT'?'Reject':'Confirm'}</button></div>
    </dialog>}
    {removal&&<ConfirmAction title={'Delete '+display(removal)+'?'}
      impact={resource==='agents'
        ?'This permanently deletes the inactive agent. Linked records may no longer show the agent’s name. Reassign any active tickets first.'
        :resource==='customers'?'This permanently removes an inactive account with no linked history.'
        :'This permanently removes an unused record. Existing accounts, projects, and ticket history may block deletion.'}
      confirm={()=>api.delete('/'+resource+'/'+removal._id)} close={()=>remove(undefined)}
      done={()=>{remove(undefined);notify('Record deleted.');go(1);reload(n=>n+1);roster.reload()}}/>}
  </div>
}




