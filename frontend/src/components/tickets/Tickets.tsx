import Summary from './Summary'
import {useState,useEffect} from 'react'
import {Link,useSearchParams,useParams,useNavigate} from 'react-router-dom'
import {Plus,TicketCheck} from 'lucide-react'
import {useForm} from 'react-hook-form'
import {zodResolver} from '@hookform/resolvers/zod'
import {z} from 'zod'
import {api,errorText,type Account} from '../../services/api'
import {Upload,uploadBody,type Attachment} from './Files'
import {useLive} from '../../services/live'
import Details from './Details'
import FilterDropdown,{type FilterOption} from '../common/FilterDropdown'

export type Options={departments?:Person[],mappings:{category:string,types:string[]}[],categories:string[],statuses:string[],priorities:string[]}
export type Person={_id:string,name:string}
export type Ticket={
  assignedAt?:string,assignmentType?:string,firstResponseAt?:string,resolutionDeadline?:string,deletedAt?:string,
  attachments:Attachment[],_id:string,ticketNumber:string,version:number,subject:string,description:string,status:string,
  issueType:string,category:string,priority:string,createdAt:string,updatedAt:string,responseDeadline:string,
  assignedAgentId?:Person,customerId:Person,companyId:{companyName:string},departmentId?:Person,
  projectId?:{_id:string,projectName:string,components?:Person[]},projectName?:string,
  projectComponentId?:string,projectVersionId?:string,resolutionDetails?:{summary:string,rootCause?:string,steps?:string},
  history:{_id:string,action:string,oldValue:string,newValue:string,actor:string,timestamp:string,reason?:string}[]
  collaborators?:{agentId:{_id:string,name?:string},status:string}[]
}
export const date=(s:string)=>new Date(s).toLocaleString()
export const title=(s:string)=>s.replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase())
export function Badge({value}:{value:string}){
  const colors:Record<string,string>={
    OPEN:'bg-blue-50 text-blue-700',ASSIGNED:'bg-indigo-50 text-indigo-700',
    IN_PROGRESS:'bg-amber-50 text-amber-800',WAITING_FOR_CUSTOMER:'bg-purple-50 text-purple-700',
    RESOLVED:'bg-green-50 text-green-700',REOPENED:'bg-red-50 text-red-700',
    Critical:'bg-red-50 text-red-700',High:'bg-orange-50 text-orange-700',Medium:'bg-blue-50 text-blue-700'
  }
  return <span className={'inline-block rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap '+(colors[value]||'bg-slate-100 text-slate-600')}>{title(value)}</span>
}
export async function choices(path:string){
  const items:Person[]=[]
  for(let page=1;;page++){
    const {data}=await api.get('/'+path,{params:{limit:100,page,active:path==='agents'?true:undefined}})
    items.push(...data.items.map((v:Person & {projectName?:string})=>({_id:v._id,name:v.projectName||v.name})))
    if(items.length>=data.total||!data.items.length)return items
  }
}
type ProjectChoice=Person & {status:string,components:(Person & {status:string,category?:string})[],versions:{_id:string,name:string,number:string,status?:string}[]}
async function projectChoices(){
  const items:ProjectChoice[]=[]
  for(let page=1;;page++){
    const {data}=await api.get('/projects',{params:{limit:100,page}})
    items.push(...data.items.map((project:ProjectChoice & {projectName:string})=>({...project,name:project.projectName})))
    if(items.length>=data.total||!data.items.length)return items
  }
}
type Props={user:Account,options:Options,projects:ProjectChoice[]}
export default function Tickets({user}:{user:Account}){
  const {ticketId}=useParams()
  const [options,set]=useState<Options>()
  const [error,fail]=useState('')
  const [projects,save]=useState<ProjectChoice[]>([])
  const [projectsLoaded,setProjectsLoaded]=useState(false)
  const [projectsError,setProjectsError]=useState('')
  function refreshProjects(){
    void projectChoices().then(save).catch(()=>{})
  }
  useLive('ticket:assigned',refreshProjects)
  useLive('ticket:reassigned',refreshProjects)
  useLive('queue:refresh',refreshProjects)
  useLive('project:updated',refreshProjects)
  useLive('project:accessChanged',refreshProjects)
  useEffect(()=>{
    let active=true
    api.get('/tickets/options')
      .then(r=>{if(active)set(r.data)})
      .catch(e=>{if(active)fail(errorText(e))})
    void projectChoices().then(items=>{if(active){save(items);setProjectsLoaded(true)}})
      .catch(e=>{if(active){setProjectsError(errorText(e));setProjectsLoaded(true)}})
    return ()=>{active=false}
  },[user])
  if(!options||(ticketId==='new'&&!projectsLoaded))return <div className="p-8">{error||'Loading tickets…'}</div>
  if(ticketId==='new'&&projectsError)return <div className="p-8">{projectsError}</div>
  const props={user,options,projects}
  return <div className="p-5 md:p-8 max-w-[1600px] mx-auto">
    {!ticketId?<Queue {...props}/>:ticketId==='new' && user.role==='CUSTOMER'?<Create {...props}/>:
      <Details key={ticketId} id={ticketId} user={user} options={options}/>}
  </div>
}

function Queue({user,options,projects}:Props){
  const showDepartment=user.role==='CUSTOMER'
  const showAssignment=user.role!=='CUSTOMER'
  const showSla=user.role==='SUPPORT_AGENT'
  const showCreated=user.role!=='SUPPORT_AGENT'
  const [revision,bump]=useState(0)
  const reload=()=>bump(v=>v+1)
  useLive('connect',reload)
  useLive('ticket:created',reload)
  useLive('ticket:updated',reload)
  useLive('queue:refresh',reload)
  useLive('message:new',reload)
  useLive('project:accessChanged',reload)
  const [params]=useSearchParams()
  const [filters,set]=useState<Record<string,string>>(()=>({
    projectId:params.get('projectId')??'',
    kind:params.get('kind')??'',status:params.get('status')??'',
    ...(user.role==='ADMIN'&&params.has('unassigned')?{unassigned:'true'}:{}),
    ...(user.role==='ADMIN'&&params.has('deleted')?{deleted:'true'}:{}),
    ...(user.role==='SUPPORT_AGENT'&&!params.has('projectId')&&params.get('kind')!=='project'?{mine:'true'}:{}),
    ...(user.role==='ADMIN'&&params.has('agent')?{agentId:params.get('agent')??''}:{})
  }))
  const [page,go]=useState(1)
  const [data,save]=useState<{items:Ticket[],total:number}>()
  const [error,fail]=useState('')
  function filter(key:string,value:string){
    set({...filters,[key]:value,...(key==='projectId'?{projectComponentId:''}:{}),...(key==='category'?{issueType:''}:{}),
      ...(user.role==='SUPPORT_AGENT'&&((key==='projectId'&&value)||(key==='kind'&&value==='project'))?{mine:''}:{})});go(1)
  }
  useEffect(()=>{
    const controller=new AbortController()
    fail('');save(undefined)
    const timer=setTimeout(()=>api.get('/tickets',{signal:controller.signal,
      params:{page,...Object.fromEntries(Object.entries(filters).filter(([,v])=>v))}})
      .then(r=>save(r.data)).catch(e=>{if(!controller.signal.aborted)fail(errorText(e))}),200)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[page,filters,revision])
  function select(key:string,label:string,items:string[]|Person[]){
    const options:FilterOption[]=[{value:'',label},...items.map(v=>typeof v==='string'?{value:v,label:title(v)}:{value:v._id,label:v.name})]
    return <FilterDropdown label={label} className="!w-auto max-w-full" value={filters[key]||''} options={options} onChange={value=>filter(key,value)}/>
  }
  return <>
    <div className="flex justify-between mb-6 gap-2 flex-wrap"><h2>{user.role==='ADMIN'?(filters.deleted?'Deleted tickets':'All tickets'):user.role==='CUSTOMER'?'My tickets':'Ticket queue'}</h2>
      {user.role==='ADMIN'&&<button className="font-semibold text-blue-700" onClick={()=>{set(filters.deleted?{}:{deleted:'true'});go(1)}}>
        {filters.deleted?'Back to all tickets':'View deleted tickets'}
      </button>}
      {user.role==='CUSTOMER'&&(projects.some(project=>project.status==='ACTIVE')?
        <Link to="/workspace/tickets/new" className="primary !w-auto px-4 hover:no-underline"><Plus size={18}/>Create ticket</Link>:
        <button type="button" disabled className="primary !w-auto px-4 opacity-60" title="No active assigned projects"><Plus size={18}/>Create ticket</button>)}</div>
    {user.role==='CUSTOMER'&&!projects.some(project=>project.status==='ACTIVE')&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-900">
      {projects.length?'Your assigned projects are not Active yet. Ask your administrator to change a project status to Active before creating tickets.':'No projects have been assigned to your account yet. Please contact your administrator.'}
    </p>}
    <Summary user={user} revision={revision}/>
    <div className="bg-white border rounded-xl overflow-hidden">
      <div className="flex gap-3 flex-wrap p-4 items-center">
        <input type="search" aria-label="Search tickets" className="max-w-xs" placeholder="Ticket ID or subject" value={filters.search||''} onChange={e=>filter('search',e.target.value)}/>
        {select('status','All statuses',options.statuses)}{select('priority','All priorities',options.priorities)}
        {select('category','All categories',options.categories.map(name=>({_id:name,name})))}
        {user.role==='ADMIN'&&<>
          {select('departmentId','All departments',options.departments||[])}
          {select('unassigned','All assignments',[{_id:'true',name:'Unassigned tickets'}])}
        </>}
        {!!projects.length&&select('projectId','All projects',projects)}
        {!!filters.projectId&&select('projectComponentId','All components',projects.find(project=>project._id===filters.projectId)?.components??[])}
        {select('kind','All ticket types',[{_id:'project',name:'Project-related'},{_id:'general',name:'General support'}])}
        {filters.category&&select('issueType','All issue types',Array.from(new Set(options.mappings.filter(m=>m.category===filters.category).flatMap(m=>m.types))).map(name=>({_id:name,name})))}
        {select('sla','All SLA statuses',[{_id:'late',name:'Overdue'},{_id:'soon',name:'Due soon'}])}
        {user.role==='SUPPORT_AGENT'&&select('mine','Department and assigned',[{_id:'true',name:'Assigned to me'}])}
        {select('sort','Recently updated',[{_id:'createdAt',name:'Newest first'},{_id:'responseDeadline',name:'Earliest deadline'}])}
        {['from','to'].map(k=><label key={k} className="flex items-center gap-2 !mb-0">{title(k)}<input className="!w-auto !pr-2" type="date" value={filters[k]||''} onChange={e=>filter(k,e.target.value)}/></label>)}
        <button className="text-blue-700" onClick={()=>{set(user.role==='SUPPORT_AGENT'?{mine:'true'}:filters.deleted?{deleted:'true'}:{});go(1)}}>Clear filters</button>
      </div>
      {error?<small className="p-5">{error}</small>:!data?<div className="h-32 bg-slate-50 animate-pulse"/>:!data.items.length?
        <div className="text-center p-12"><TicketCheck className="mx-auto mb-3 text-slate-400"/>No matching tickets{user.role==='SUPPORT_AGENT'&&<p className='mt-2'>Your queue shows tickets assigned to you or routed to your department. An admin can assign an open ticket directly.</p>}</div>:
        <div className={user.role==='ADMIN'?'overflow-x-hidden':'overflow-auto'}><table className={'text-left w-full '+(user.role==='ADMIN'?'table-fixed':'')}><thead><tr>{[...(user.role==='ADMIN'?['Raised by']:[]),'Ticket','Project','Priority','Status','Agent',...(showAssignment?['Assignment']:[]),
          ...(showDepartment?['Department']:[]),'Category / issue',...(showSla?['SLA']:[]),...(showCreated?['Created']:[])].map(v=><th key={v}>{v}</th>)}</tr></thead>
        <tbody>{data.items.map(t=><tr key={t._id}>
          {user.role==='ADMIN'&&<td className="break-words whitespace-normal">{t.customerId?.name||'—'}</td>}
          <td className={(user.role==='ADMIN'?'break-words whitespace-normal':'!min-w-56')}><Link to={'/workspace/tickets/'+t._id}>{t.ticketNumber}<div className="text-slate-800">{t.subject}</div></Link></td>
          <td>{t.projectId?<Link to={'/workspace/projects/'+t.projectId._id}>{t.projectId.projectName}</Link>:t.projectName||'General support'}
            <p>{t.projectId?.components?.find(component=>component._id===t.projectComponentId)?.name}</p></td>
          <td><Badge value={t.priority}/></td><td><Badge value={t.status}/></td>
          <td>{t.assignedAgentId?.name||'Unassigned'}</td>
          {showAssignment&&<td>{t.assignmentType?title(t.assignmentType):t.assignedAgentId?'Manual':'Admin'}{t.assignedAt&&<p className="whitespace-nowrap">{new Date(t.assignedAt).toLocaleDateString()}</p>}</td>}
          {showDepartment&&<td>{t.departmentId?.name||'—'}</td>}
          <td>{t.category}<p>{t.issueType}</p></td>
          {showSla&&<td>{t.firstResponseAt?'Responded':'Reply by '+date(t.responseDeadline)}{t.resolutionDeadline&&<p>Resolve by {date(t.resolutionDeadline)}</p>}</td>}
          {showCreated&&<td className="whitespace-nowrap">{user.role==='ADMIN'||user.role==='CUSTOMER'?new Date(t.createdAt).toLocaleDateString():date(t.createdAt)}</td>}
        </tr>)}</tbody></table></div>}
      {data&&<div className="flex gap-4 border-t p-4"><span className="mr-auto">{data.total} tickets</span>
        <button disabled={page===1} onClick={()=>go(page-1)}>Previous</button>{page}
        <button disabled={page*10>=data.total} onClick={()=>go(page+1)}>Next</button></div>}
    </div>
  </>
}
const required=(max:number)=>z.string().trim().min(1,'Required').max(max)
const schema=z.object({subject:required(160),description:required(6000),issueType:required(80),
  category:required(100),priority:required(20),projectId:z.string().min(1,'Select an assigned project'),
  projectComponentId:z.string(),projectVersionId:z.string()})
type Form=z.infer<typeof schema>
function Create({projects,options}:Props){
  const [files,selectFiles]=useState<File[]>([])
  const navigate=useNavigate()
  const [error,fail]=useState('')
  const {register,watch,setValue,handleSubmit,formState:{errors,isSubmitting}}=useForm<Form>({resolver:zodResolver(schema),
    defaultValues:{projectId:'',projectComponentId:'',projectVersionId:''}})
  const category=watch('category')
  const project=projects.find(p=>p._id===watch('projectId'))
  const assignedProjects=projects.filter(project=>project.status==='ACTIVE')
  const components=project?.components.filter(c=>c.status==='ACTIVE')??[]
  const component=components.find(c=>c._id===watch('projectComponentId'))
  const types=Array.from(new Set(options.mappings.filter(m=>m.category===category).flatMap(m=>m.types)))
  async function submit(data:Form){
    try{
      const result=await api.post('/tickets',uploadBody({...data,projectId:data.projectId||undefined,
        projectComponentId:data.projectComponentId||undefined,projectVersionId:data.projectVersionId||undefined},files))
      navigate('/workspace/tickets/'+result.data._id,{replace:true,state:{created:true}})
    }catch(e){fail(errorText(e))}
  }
  if(!assignedProjects.length)return <div className="max-w-3xl"><Link to="/workspace/tickets">← Tickets</Link><h2 className="my-4">Create ticket</h2>
    <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">
      {projects.length?'Your assigned projects are not Active yet. Ask your administrator to change a project status to Active before creating tickets.':'No projects have been assigned to your account yet. Please contact your administrator.'}
    </p></div>
  return <div className="max-w-3xl"><Link to="/workspace/tickets">← Tickets</Link><h2 className="my-4">Create ticket</h2>
    <form className="bg-white rounded-xl border p-6 space-y-4" onSubmit={handleSubmit(submit)}>
      <label>Subject<input {...register('subject')} placeholder="Summarize the issue"/></label>
      <label>Description<textarea rows={6} {...register('description')} placeholder="What happened and what did you expect?"/></label>
      <label>Project<select required {...register('projectId',{onChange:()=>{
        setValue('projectComponentId','')
        setValue('projectVersionId','')
      }})}><option value="">Select an assigned project</option>
        {assignedProjects.map(p=><option value={p._id} key={p._id}>{p.name}</option>)}</select></label>
      {project&&<><label>Component<select {...register('projectComponentId')} required={!!project.components.length}>
        <option value="">Select component</option>
        {components.map(c=><option value={c._id} key={c._id}>{c.name}{c.category?' · '+c.category:''}</option>)}</select></label>
        {component&&<div className="rounded-lg border bg-slate-50 px-3 py-2"><span className="text-xs font-semibold text-slate-600">Component category</span><p className="text-sm text-slate-800">{component.category||'Not specified'}</p></div>}
        {!!project.components.length&&!components.length&&<small>This project has no active components.</small>}
        {!!project.versions.length&&<label>Version (optional)<select {...register('projectVersionId')}>
          <option value="">Select version</option>{project.versions.map(v=><option value={v._id} key={v._id}>{v.number} · {v.name}</option>)}</select></label>}</>}
      <label>Category<select {...register('category',{onChange:()=>setValue('issueType','')})}><option value="">Select category</option>{options.categories.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Issue type{types.length?<select {...register('issueType')}><option value="">Select issue type</option>{types.map(v=><option key={v}>{v}</option>)}</select>:<input disabled={!category} {...register('issueType')} placeholder="Describe the issue type"/>}</label>
      <label>Priority<select defaultValue="Medium" {...register('priority')}>{options.priorities.map(c=><option key={c}>{c}</option>)}</select></label>
      <Upload select={selectFiles}/>
      {Object.entries(errors).map(([key,e])=><small key={key}>{key==='issueType'?'Issue type':key==='projectId'?'Project':title(key)} — {e.message}</small>)}
      {error&&<small>{error}</small>}<button disabled={isSubmitting} className="primary">{isSubmitting?'Creating…':'Create ticket'}</button>
    </form></div>
}




