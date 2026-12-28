import {useState} from 'react'
import type {FormEvent} from 'react'
import {Link,useLocation,useNavigate,useParams} from 'react-router-dom'
import {api,errorText,type Account} from '../services/api'
import {useLive} from '../services/live'
import {useResource} from '../hooks/useResource'
import {Loading,Pages} from '../components/common/Support'
import {ConfirmAction} from '../components/common/ConfirmAction'
import {Downloads,Upload,uploadBody,type Attachment} from '../components/tickets/Files'
import {Badge,date,title,type Person} from '../components/tickets/Tickets'
import {Pencil,Trash2} from 'lucide-react'
import {IconAction} from '../components/common/IconAction'
import FilterDropdown from '../components/common/FilterDropdown'

export const projectStatuses=['PLANNING','ACTIVE','ON_HOLD','COMPLETED','ARCHIVED']
type Component={_id:string,name:string,description:string,category:string,departmentId?:Person,leadId?:Person,status:string}
type Release={_id:string,name:string,number:string,releaseDate?:string,status:string,releaseNotes:string,description:string}
type Related={_id:string,ticketNumber:string,subject:string,category:string,issueType:string,status:string,priority:string,
  createdAt:string,updatedAt:string,projectComponentId?:string,departmentId?:Person,assignedAgentId?:Person}
type Counts={total:number,open:number,progress:number,resolved:number}
export type ProjectRecord={
  _id:string,projectName:string,projectKey:string,status:string,companyId?:{_id:string,companyName:string},
  departmentIds?:Person[],components:Component[],versions:Release[],documents?:Attachment[],tickets?:Related[],
  activity?:{_id:string,actor:string,action:string,timestamp:string}[],counts?:Counts,updatedAt:string,
  componentIssues?:{_id:string,total:number,open:number}[],
  shareTechnicalDetails?:boolean,
  [field:string]:unknown
}

const basic=[['projectName','Project name'],['projectKey','Project key'],['description','Short description'],
  ['detailedDescription','Detailed description'],['projectType','Project type'],['owner','Project owner'],
  ['projectManager','Project manager'],['startDate','Start date'],['expectedEndDate','Expected completion']]
const technical=[['domain','Domain'],['technologyStack','Technology stack'],['languages','Programming languages'],
  ['frontend','Frontend technologies'],['backend','Backend technologies'],['database','Database'],
  ['frameworks','Frameworks and libraries'],['infrastructure','Infrastructure'],['deployment','Deployment platform'],
  ['repositoryUrl','Repository URL'],['apiDocumentationUrl','API documentation URL'],
  ['technicalDocumentationUrl','Technical documentation URL']]
const scopeFields=[['objectives','Objectives'],['scope','Scope'],['technicalNotes','Technical notes'],
  ['dependencies','Dependencies'],['limitations','Known limitations'],['additionalInformation','Additional information']]
const tagFields=['technologyStack','languages','frontend','backend','database','frameworks']

function Filter({label,value,onChange,items}:{label:string,value:string,onChange:(s:string)=>void,items:Person[]}){
  return <FilterDropdown label={label} className="!w-auto max-w-full" value={value} options={[{value:'',label},...items.map(i=>({value:i._id,label:i.name}))]} onChange={onChange}/>
}

export function useProject(id?:string){
  const resource=useResource<ProjectRecord>(id?'/projects/'+id:'/projects?limit=1',id?30000:0)
  useLive<{projectId:string}>('project:updated',event=>{if(event.projectId===id)resource.reload()})
  return resource
}

function Movement({counts}:{counts?:Counts}){
  return <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
    {(['total','open','progress','resolved'] as const).map((k,i)=><div key={k} className="rounded-lg bg-slate-50 p-3">
      <dt className="text-sm text-slate-600">{['Total tickets','Open','In progress','Resolved'][i]}</dt>
      <dd className="text-lg font-semibold">{counts?.[k]??0}</dd></div>)}
  </dl>
}

function Fields({pairs,item}:{pairs:string[][],item?:ProjectRecord}){
  return <div className="grid gap-4 sm:grid-cols-2">
    {pairs.map(([key,label])=>{
      const value=item?.[key]
      const field=Array.isArray(value)?value.join(', '):String(value??'')
      const isDate=key.endsWith('Date')
      return <label key={key}>{label}
        {['description','detailedDescription','infrastructure',...scopeFields.map(([name])=>name)].includes(key)
          ?<textarea name={key} rows={3} maxLength={key==='description'?300:key==='detailedDescription'?3000:
            key==='infrastructure'?1000:2000} defaultValue={field}/>
          :<input name={key} required={key==='projectName'} type={isDate?'date':key.endsWith('Url')?'url':'text'}
            defaultValue={isDate?field.slice(0,10):field} placeholder={tagFields.includes(key)?'Separate with commas':undefined}/>}
      </label>
    })}
  </div>
}

export function ProjectEditor({item,lockedCompany,done}:{item?:ProjectRecord,
  lockedCompany?:{_id:string,companyName:string},done:(id?:string)=>void}){
  const companies=useResource<{items:{_id:string,companyName:string}[]}>(lockedCompany?undefined:'/companies?limit=100')
  const departments=useResource<{items:Person[]}>('/departments?limit=100&active=true')
  const [companyId,setCompany]=useState(lockedCompany?._id??item?.companyId?._id??'')
  const [saving,wait]=useState(false)
  const [error,fail]=useState('')
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=new FormData(event.currentTarget)
    const body:Record<string,unknown>=Object.fromEntries(form)
    delete body.departmentIds
    if(!String(body.projectKey??'').trim())delete body.projectKey
    body.companyId=companyId
    body.shareTechnicalDetails=form.has('shareTechnicalDetails')
    for(const key of tagFields)body[key]=String(body[key]??'').split(',').map(item=>item.trim()).filter(Boolean)
    for(const key of ['startDate','expectedEndDate'])if(!body[key])body[key]=null
    if(departments.data)body.departmentIds=form.getAll('departmentIds')
    wait(true);fail('')
    try{
      const result=item?await api.put('/projects/'+item._id,body):await api.post('/projects',body)
      done(result.data.id)
    }catch(e){
      const response=(e as {response?:{data?:{fields?:Record<string,string[]>}}}).response?.data
      const labels=Object.fromEntries([...basic,...technical,...scopeFields].map(([key,label])=>[key,label]))
      const issues=Object.entries(response?.fields??{}).flatMap(([key,messages])=>
        (messages??[]).map(message=>(labels[key]??key)+': '+message))
      fail(issues.length?issues.join(' '):errorText(e))
    }
    finally{wait(false)}
  }
  return <form className="panel space-y-5" onSubmit={save}>
    <h2>{item?'Edit project':'Create project'}</h2>
    <fieldset disabled={saving} className="space-y-5">
      <h3>Basic information</h3><Fields pairs={basic} item={item}/>
      <label>Status<select name="status" defaultValue={item?.status??'PLANNING'}>
        {projectStatuses.map(value=><option key={value} value={value}>{title(value)}</option>)}</select></label>
      {lockedCompany?<p>Company · {lockedCompany.companyName}</p>:<label>Company
        <select required value={companyId} onChange={e=>setCompany(e.target.value)}>
          <option value="">Select a company</option>
          {companies.data?.items.map(c=><option key={c._id} value={c._id}>{c.companyName}</option>)}
          {item?.companyId&&!companies.data?.items.some(c=>c._id===item.companyId?._id)&&
            <option value={item.companyId._id}>{item.companyId.companyName}</option>}
        </select>
      </label>}
      {!lockedCompany&&companies.error&&<small role="alert">{companies.error} <button type="button" onClick={companies.reload}>Retry</button></small>}
      {!lockedCompany&&companies.data?.items.length===0&&<p>Create a company before saving a project.</p>}
      {departments.data&&<label>Associated departments
        <select name="departmentIds" multiple size={Math.min(6,Math.max(2,departments.data.items.length))}
          defaultValue={item?.departmentIds?.map(d=>d._id)??[]}>
          {departments.data.items.map(d=><option key={d._id} value={d._id}>{d.name}</option>)}</select>
      </label>}
      <h3>Technical information</h3><Fields pairs={technical} item={item}/>
      <label className="flex items-center gap-2"><input name="shareTechnicalDetails" type="checkbox" className="!h-4 !w-4"
        defaultChecked={item?.shareTechnicalDetails}/> Share project manager and technology summary with company customers</label>
      <h3>Objectives and scope</h3><Fields pairs={scopeFields} item={item}/>
      <div className="flex gap-4"><button className="primary !w-auto px-4" disabled={!companyId}>{saving?'Saving…':'Save project'}</button>
        <button type="button" onClick={()=>done()}>Cancel</button></div>
    </fieldset>
    {error&&<small role="alert">{error}</small>}
  </form>
}

export default function Projects({user}:{user:Account}){
  const {ticketId:id}=useParams()
  return id?<ProjectDetails key={id} id={id} user={user}/>:<ProjectList user={user}/>
}

function ProjectList({user}:{user:Account}){
  const admin=user.role==='ADMIN'
  const navigate=useNavigate()
  const location=useLocation()
  const [deleted,setDeleted]=useState(false)
  const [restoring,restore]=useState<ProjectRecord>()
  const [notice,notify]=useState<string>(location.state?.notice??'')
  const [create,setCreate]=useState(false)
  const [search,setSearch]=useState('')
  const [status,setStatus]=useState('')
  const [companyId,setCompany]=useState('')
  const [departmentId,setDepartment]=useState('')
  const [sort,setSort]=useState('updatedAt')
  const [page,setPage]=useState(1)
  const args=new URLSearchParams({page:String(page),search,sort})
  for(const [key,value] of Object.entries({status,companyId,departmentId}))if(value)args.set(key,value)
  if(deleted)args.set('deleted','true')
  const projects=useResource<{items:ProjectRecord[],total:number}>('/projects?'+args,30000)
  const companies=useResource<{items:{_id:string,companyName:string}[]}>(admin?'/companies?limit=100':'/projects?limit=1')
  const departments=useResource<{items:Person[]}>(admin?'/departments?limit=100':'/projects?limit=1')
  useLive('project:updated',projects.reload)
  useLive('directory:updated',projects.reload)
  if(create)return <ProjectEditor done={id=>{setCreate(false);if(id)navigate('/workspace/projects/'+id)}}/>
  return <>
    <div className="flex flex-wrap justify-between gap-3"><h2>{deleted?'Deleted projects':'Projects'}</h2>
      {admin&&<div className="flex flex-wrap items-center gap-4">
        <button className="text-blue-700" onClick={()=>{setDeleted(!deleted);setPage(1);notify('')}}>
          {deleted?'Back to projects':'View deleted projects'}
        </button>
        {!deleted&&<button className="primary !w-auto px-4" onClick={()=>setCreate(true)}>Create project</button>}
      </div>}</div>
    {notice&&<p role="status" className="text-green-700">{notice}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <input className="max-w-xs" aria-label="Search projects" placeholder="Project name, key or description" maxLength={100}
        value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}/>
      <div className="ml-auto flex flex-wrap justify-end gap-3">
        <Filter label="All statuses" value={status} onChange={s=>{setStatus(s);setPage(1)}}
          items={projectStatuses.map(s=>({_id:s,name:title(s)}))}/>
        {admin&&<>
          <Filter label="All companies" value={companyId} onChange={s=>{setCompany(s);setPage(1)}}
            items={companies.data?.items.map(c=>({_id:c._id,name:c.companyName}))??[]}/>
          <Filter label="All departments" value={departmentId} onChange={s=>{setDepartment(s);setPage(1)}} items={departments.data?.items??[]}/>
        </>}
        <FilterDropdown label="Sort projects" className="!w-auto" value={sort} options={[{value:'updatedAt',label:'Recently updated'},{value:'projectName',label:'Name'},{value:'startDate',label:'Start date'}]} onChange={value=>{setSort(value);setPage(1)}}/>
      </div>
    </div>
    {!projects.data?<Loading error={projects.error} reload={projects.reload}/>:<>
      {!projects.data.total&&<p className="panel">{!search&&!status&&user.role==='CUSTOMER'?
        'No projects are assigned to your account yet.':user.role==='SUPPORT_AGENT'&&!search&&!status?
          'Projects appear here when a project ticket is assigned to you or routed to your department.':'No matching projects.'}</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {projects.data.items.map(p=><article className="panel min-w-0 space-y-3" key={p._id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><p className="text-xs">{p.projectKey} · {p.companyId?.companyName??'Company association required'}</p>
              {deleted?<strong className="text-lg">{p.projectName}</strong>:
                <Link className="text-lg" to={'/workspace/projects/'+p._id}>{p.projectName}</Link>}</div><Badge value={p.status}/>
          </div>
          {!!p.description&&<p>{String(p.description)}</p>}
          <p className="text-sm">{['owner','projectManager','startDate','expectedEndDate'].map((k,i)=>Boolean(p[k])&&
            <span className="mr-3 inline-block" key={k}>{['Owner','Manager','Start','Expected'][i]} · {String(p[k]).slice(0,k.endsWith('Date')?10:100)}</span>)}</p>
          {!!p.departmentIds?.length&&<p>{p.departmentIds.map(d=>d.name).join(' · ')}</p>}
          {!!p.components.length&&<p className="text-sm">Components · {p.components.map(component=>component.name).join(' · ')}</p>}
          <Movement counts={p.counts}/>
          <div className="flex flex-wrap justify-between gap-2 text-xs"><span>Updated {date(p.updatedAt)}</span>
            {deleted?<button className="font-semibold text-blue-700" onClick={()=>restore(p)}>Restore project</button>:
              <Link to={'/workspace/projects/'+p._id}>View details</Link>}</div>
        </article>)}
      </div>
      <Pages page={page} total={projects.data.total} go={setPage}/>
    </>}
    {restoring&&<ConfirmAction title={'Restore '+restoring.projectName+'?'} label="Restore"
      impact="The project will reappear with its previous status."
      confirm={()=>api.patch('/projects/'+restoring._id+'/restore')} close={()=>restore(undefined)}
      done={()=>{restore(undefined);notify('Project restored.');setPage(1);projects.reload()}}/>}
  </>
}

function TextDetails({fields,item}:{fields:string[][],item:ProjectRecord}){
  return <dl className="grid gap-3 sm:grid-cols-2">
    {fields.map(([key,label])=>{
      const value=item[key]
      if(!value||(Array.isArray(value)&&!value.length))return null
      return <div key={key} className="min-w-0"><dt className="text-sm font-semibold">{label}</dt><dd className="whitespace-pre-wrap break-words">
        {key.endsWith('Url')?<a href={String(value)} target="_blank" rel="noreferrer">{String(value)}</a>:
          Array.isArray(value)?value.join(', '):String(value).slice(0,key.endsWith('Date')?10:undefined)}</dd></div>
    })}
  </dl>
}

export function ProjectContext({id,componentId,versionId,hideRelatedTickets=false}:{id:string,componentId?:string,versionId?:string,hideRelatedTickets?:boolean}){
  const {data,error,reload}=useProject(id)
  if(!data)return <Loading error={error} reload={reload}/>
  const component=data.components.find(c=>c._id===componentId)
  const version=data.versions.find(v=>v._id===versionId)
  return <article className="panel space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3>{data.projectName} · {data.projectKey}</h3><Badge value={data.status}/></div>
    <TextDetails fields={[['description','Description'],['projectManager','Project manager'],...technical]} item={data}/>
    {component&&<div><h4 className="font-semibold">{component.name}</h4><p>{component.description}</p>
      <p>{[component.departmentId?.name,component.leadId?.name].filter(Boolean).join(' · ')}</p></div>}
    {version&&<div><strong>{version.name} · {version.number}</strong>
      {version.releaseDate&&<p>{version.releaseDate.slice(0,10)}</p>}<p>{version.releaseNotes}</p></div>}
    {!!data.documents?.length&&<Downloads path={'/projects/'+id} segment="documents" files={data.documents}/>}
    {!hideRelatedTickets&&<RelatedTickets item={data} componentId={componentId}/>}
    <Link to={'/workspace/projects/'+id}>View Full Project Details</Link>
  </article>
}

function RelatedTickets({item,componentId}:{item:ProjectRecord,componentId?:string}){
  const tickets=item.tickets??[]
  const ordered=componentId?[...tickets].sort((a,b)=>Number(b.projectComponentId===componentId)-Number(a.projectComponentId===componentId)):tickets
  return <div className="space-y-2"><h3>Related tickets</h3>
    {!componentId&&!!item.componentIssues?.length&&<div className="flex flex-wrap gap-2">
      {item.componentIssues.map(row=><span key={row._id} className="rounded-lg bg-slate-100 px-3 py-2 text-sm">
        {item.components.find(component=>component._id===row._id)?.name??'Component'} · {row.total} total · {row.open} open
      </span>)}
    </div>}
    {!ordered.length&&<p>No related tickets.</p>}
    {ordered.slice(0,componentId?5:30).map(t=><div className="flex flex-wrap items-start justify-between gap-2 border-t py-2" key={t._id}>
      <div><Link to={'/workspace/tickets/'+t._id}>{t.ticketNumber} · {t.subject}</Link>
        <p className="text-xs">{[t.category,t.issueType,item.components.find(c=>c._id===t.projectComponentId)?.name,
          t.departmentId?.name,t.assignedAgentId?.name,date(t.createdAt)].filter(Boolean).join(' · ')}</p></div>
      <div className="flex gap-2"><Badge value={t.status}/><Badge value={t.priority}/></div>
    </div>)}
    {ordered.length>0&&<Link to={'/workspace/tickets?projectId='+item._id}>View all project tickets</Link>}
  </div>
}

function ProjectDetails({id,user}:{id:string,user:Account}){
  const {data,error,reload}=useProject(id)
  const navigate=useNavigate()
  const [tab,setTab]=useState('Overview')
  const [editing,edit]=useState(false)
  const [action,setAction]=useState<'archive'|'delete'>()
  const [notice,notify]=useState('')
  const admin=user.role==='ADMIN'
  const staff=user.role!=='CUSTOMER'
  if(!data)return <Loading error={error} reload={reload}/>
  if(editing)return <ProjectEditor item={data} done={saved=>{edit(false);if(saved)reload()}}/>
  const tabs=['Overview',...(staff||data.shareTechnicalDetails?['Technical Details']:[]),'Components','Versions','Related Tickets','Documents',...(staff?['Activity History']:[])]
  return <>
    <Link to="/workspace/projects">← Projects</Link>
    <div className="flex flex-wrap justify-between gap-3"><div><p>{data.projectKey}</p><h2>{data.projectName}</h2><Badge value={data.status}/></div>
      {admin&&<div className="flex flex-wrap items-center gap-4">
        <IconAction label="Edit project" icon={Pencil} onClick={()=>edit(true)}/>
        {data.status!=='ARCHIVED'&&<button onClick={()=>setAction('archive')}>Archive project</button>}
        {!data.counts?.total&&!data.components.length&&!data.versions.length&&!data.documents?.length&&
          <IconAction label="Delete project" icon={Trash2} tone="red" onClick={()=>setAction('delete')}/>}
      </div>}</div>
    {notice&&<p role="status" className="text-green-700">{notice}</p>}
    {action&&<ConfirmAction title={(action==='archive'?'Archive ':'Delete ')+data.projectName+'?'}
      label={action==='archive'?'Archive':'Delete'}
      impact={action==='archive'?'New tickets cannot use the project. Historical tickets keep their project reference.':
        'This hides the unused project and retains its history for recovery.'}
      confirm={()=>action==='archive'?api.patch('/projects/'+id+'/status',{status:'ARCHIVED'}):api.delete('/projects/'+id)}
      close={()=>setAction(undefined)} done={()=>{
        setAction(undefined)
        if(action==='delete')navigate('/workspace/projects',{state:{notice:'Project deleted.'}})
        else {notify('Project archived.');reload()}
      }}/>}
    <nav aria-label="Project sections" className="flex flex-wrap gap-2">
      {tabs.map(name=><button key={name} aria-pressed={name===tab}
        className={'rounded-lg px-3 py-2 '+(name===tab?'bg-blue-700 text-white':'bg-white text-slate-700')}
        onClick={()=>setTab(name)}>{name}</button>)}
    </nav>
    <div className="panel space-y-4">
      {tab==='Overview'&&<><h3>Project overview</h3><TextDetails fields={basic.filter(([field])=>!['projectName','projectKey'].includes(field))} item={data}/>
        {!!data.departmentIds?.length&&<p>{data.departmentIds.map(d=>d.name).join(' · ')}</p>}
        <Movement counts={data.counts}/><ProjectActivity item={data} compact/></>}
      {tab==='Technical Details'&&(staff||data.shareTechnicalDetails)&&<>
        <h3>Technical details</h3><TextDetails fields={technical} item={data}/>
        {staff&&<><h3>Objectives and scope</h3><TextDetails fields={scopeFields} item={data}/></>}</>}
      {tab==='Components'&&<ProjectEntries key="components" item={data} field="components" admin={admin} reload={reload}/>}
      {tab==='Versions'&&<ProjectEntries key="versions" item={data} field="versions" admin={admin} reload={reload}/>}
      {tab==='Related Tickets'&&<RelatedTickets item={data}/>}
      {tab==='Documents'&&<Documents item={data} admin={admin} reload={reload}/>}
      {tab==='Activity History'&&<ProjectActivity item={data}/>}
    </div>
  </>
}

function ProjectActivity({item,compact=false}:{item:ProjectRecord,compact?:boolean}){
  const project=(item.activity??[]).map(event=>({key:event._id,text:event.action+' · '+event.actor,time:event.timestamp}))
  const tickets=(item.tickets??[]).map(ticket=>({key:ticket._id,text:ticket.ticketNumber+' · '+title(ticket.status),time:ticket.updatedAt}))
  const events=[...project,...tickets].sort((a,b)=>b.time.localeCompare(a.time))
  return <div><h3>Recent activity</h3>{!events.length&&<p>No activity yet.</p>}
    {events.slice(0,compact?5:40).map(event=><p className="border-t py-2" key={event.key}>{event.text} · {date(event.time)}</p>)}</div>
}

function ProjectEntries({item,field,admin,reload}:{item:ProjectRecord,field:'components'|'versions',admin:boolean,reload:()=>void}){
  const [editing,edit]=useState<Component|Release|null>()
  const [department,setDepartment]=useState('')
  const [error,fail]=useState('')
  const [saving,wait]=useState(false)
  const components=field==='components'
  const departments=useResource<{items:Person[]}>(admin&&components?'/departments?limit=100&active=true':'/projects?limit=1')
  const agents=useResource<{items:Person[]}>(admin&&department?'/agents?limit=100&active=true&departmentId='+department:'/projects?limit=1')
  const setEditor=(entry:Component|Release|null)=>{
    fail('')
    setDepartment(entry&&'departmentId' in entry?entry.departmentId?._id??'':'')
    edit(entry)
  }
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const body:Record<string,unknown>=Object.fromEntries(new FormData(event.currentTarget))
    for(const key of components?['departmentId','leadId']:['releaseDate'])if(!body[key])body[key]=null
    wait(true);fail('')
    try{
      const path='/projects/'+item._id+'/'+field
      if(editing)await api.put(path+'/'+editing._id,body)
      else await api.post(path,body)
      edit(undefined);reload()
    }catch(e){fail(errorText(e))}
    finally{wait(false)}
  }
  const values=editing as Partial<Component&Release>|null|undefined
  return <div className="space-y-3"><div className="flex items-center justify-between">
    <h3>{components?'Components':'Versions'}</h3>{admin&&editing===undefined&&<button className="text-blue-700" onClick={()=>setEditor(null)}>{components?'Add component':'Add version'}</button>}
    </div>
    {editing!==undefined&&<form className="space-y-3 rounded-lg border p-4" onSubmit={save}>
      <label>Name<input name="name" required defaultValue={values?.name}/></label>
      {components?<>
        <label>Technical category<input name="category" defaultValue={values?.category}/></label>
        <label>Responsible department<select name="departmentId" value={department} onChange={e=>setDepartment(e.target.value)}><option value="">Use issue type routing</option>
          {departments.data?.items.map(d=><option value={d._id} key={d._id}>{d.name}</option>)}</select></label>
        <label>Component lead<select name="leadId" key={department} defaultValue={department===values?.departmentId?._id?values?.leadId?._id??'':''}><option value="">No lead</option>
          {department&&agents.data?.items.map(a=><option key={a._id} value={a._id}>{a.name}</option>)}</select></label>
      </>:<>
        <label>Version number<input name="number" required defaultValue={values?.number}/></label>
        <label>Release date<input name="releaseDate" type="date" defaultValue={values?.releaseDate?.slice(0,10)}/></label>
        <label>Release notes<textarea name="releaseNotes" defaultValue={values?.releaseNotes}/></label>
      </>}
      <label>Status<select name="status" defaultValue={values?.status}>
        {(components?['ACTIVE','ON_HOLD','RETIRED']:['PLANNED','RELEASED','RETIRED']).map(s=><option value={s} key={s}>{title(s)}</option>)}</select></label>
      <label>Description<textarea name="description" defaultValue={values?.description}/></label>
      {error&&<small role="alert">{error}</small>}
      <div className="flex gap-3"><button disabled={saving} className="primary !w-auto px-4">Save</button><button type="button" onClick={()=>edit(undefined)}>Cancel</button></div>
    </form>}
    {!item[field].length&&<p>No {field} yet.</p>}
    {item[field].map(entry=><div key={entry._id} className="border-t py-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>{entry.name}{'number' in entry&&' · '+entry.number}</strong>
        {entry.status&&<Badge value={entry.status}/>}</div>
      <p>{entry.description}</p>
      {'departmentId' in entry&&<p>{entry.departmentId?.name} {entry.leadId&&'· '+entry.leadId.name}</p>}
      {'releaseDate' in entry&&entry.releaseDate&&<p>{entry.releaseDate.slice(0,10)}</p>}
      {'releaseNotes' in entry&&<p className="whitespace-pre-wrap">{entry.releaseNotes}</p>}
      {admin&&<IconAction label="Edit" icon={Pencil} onClick={()=>setEditor(entry)}/>}
    </div>)}
  </div>
}

function Documents({item,admin,reload}:{item:ProjectRecord,admin:boolean,reload:()=>void}){
  const [files,setFiles]=useState<File[]>([])
  const [formKey,reset]=useState(0)
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [notice,notify]=useState('')
  const path='/projects/'+item._id
  async function upload(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const visibility=String(new FormData(event.currentTarget).get('visibility'))
    wait(true);fail('');notify('')
    try{await api.post(path+'/documents',uploadBody({visibility},files));setFiles([]);reset(n=>n+1);reload()}
    catch(e){fail(errorText(e))}
    finally{wait(false)}
  }
  return <div className="space-y-4"><h3>Project documents</h3>
    {admin&&<form key={formKey} onSubmit={upload} className="space-y-3">
      <label>Access<select name="visibility"><option value="INTERNAL">Staff with project access</option><option value="PUBLIC">Include authorized customers</option></select></label>
      <Upload select={setFiles}/><button disabled={busy||!files.length} className="primary !w-auto px-4">Upload documents</button>
    </form>}
    {!item.documents?.length&&<p>No documents available.</p>}
    <Downloads path={path} segment="documents" files={item.documents??[]} removable={()=>admin&&!busy}
      removed={()=>{notify('Project document removed.');reload()}}/>
    {notice&&<p role="status" className="text-green-700">{notice}</p>}
    {error&&<small role="alert">{error}</small>}
  </div>
}
