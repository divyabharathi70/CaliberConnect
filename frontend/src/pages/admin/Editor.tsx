import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {useForm} from 'react-hook-form'
import {z} from 'zod'
import {X} from 'lucide-react'
import {api,errorText} from '../../services/api'
import {sections,labels,display,type Entry,type Section} from './fields'
import {useResource} from '../../hooks/useResource'
import {Loading,Pages} from '../../components/common/Support'
const ProjectEditor=lazy(()=>import('../Projects').then(module=>({default:module.ProjectEditor})))

type Props={resource:Section,item?:Entry,close:()=>void,saved:(values:Record<string,unknown>)=>void}
const rules:Record<string,z.ZodType>={
  email:z.email().max(254),contactEmail:z.email().max(254),
  companyName:z.string().min(2).max(150),
  password:z.string().min(12).refine(s=>new TextEncoder().encode(s).length<=72,'Maximum 72 bytes'),
  phone:z.string().regex(/^\+?[0-9 ()-]{7,24}$/,'Enter a valid number').refine(s=>s.replace(/\D/g,'').length>=7,'Use at least seven digits'),
  address:z.string().max(300),description:z.string().max(1500),
  status:z.enum(['Active','On hold','Completed']),isActive:z.enum(['Active','Inactive']),
  companyId:z.string().length(24,'Choose a company'),departmentId:z.union([z.literal('').transform(()=>null),z.string().length(24)]),
  availability:z.enum(['Available','Busy','Unavailable','Away']),
  onLeave:z.enum(['Yes','No']).transform(v=>v==='Yes'),
  workloadLimit:z.coerce.number().int().min(1).max(500)
}
const tags=z.array(z.string().max(80)).max(30)
export default function Editor({resource,item,close,saved}:Props){
  const modal=useRef<HTMLDialogElement>(null)
  const confirmation=useRef<HTMLDialogElement>(null)
  const [pendingChange,setPendingChange]=useState<Record<string,unknown>>()
  const [savingChange,setSavingChange]=useState(false)
  const [options,setOptions]=useState<Entry[]>([])
  const [error,setError]=useState('')
  const [newProject,openProject]=useState(false)
  const [projectIds,setProjects]=useState<string[]>(()=>((item?.projects as {_id:string}[]|undefined)??[]).map(project=>project._id))
  const [projectNotice,notifyProject]=useState('')
  const {register,watch,resetField,handleSubmit,setError:invalid,formState:{errors,isSubmitting}}=useForm<Record<string,string>>()
  const companyId=watch('companyId')
  const company=resource==='customers'?(item?item.companyId as Entry|undefined:options.find(option=>option._id===companyId)):undefined
  const fields=sections[resource].fields.filter(f=>!['activeTickets','totalTickets','agentCount','ticketCount'].includes(f) &&
    !(item&&f==='companyId')&&!(item&&resource==='agents'&&f==='skills'))
  if(!item && ['agents','customers'].includes(resource)) fields.push('password')
  const source=fields.includes('companyId')?'companies':fields.includes('departmentId')?'departments':''
  useEffect(()=>{
    modal.current?.showModal()
    if(!source)return
    const controller=new AbortController()
    async function load(){
      const all:Entry[]=[]
      for(let page=1;;page++){
        const {data}=await api.get('/'+source,{params:{page,limit:100},signal:controller.signal})
        all.push(...data.items)
        if(all.length>=data.total || !data.items.length) break
      }
      setOptions(all)
      if(!all.length&&source==='companies')setError('Create a company first.')
    }
    load().catch(e=>{if(!controller.signal.aborted)setError(errorText(e))})
    return ()=>controller.abort()
  },[source])
  useEffect(()=>{
    if(options.length && item?.departmentId) resetField('departmentId',{defaultValue:(item.departmentId as Entry)._id})
  },[options,item,resetField])
  useEffect(()=>{
    const dialog=confirmation.current
    if(pendingChange&&!dialog?.open)dialog?.showModal()
    if(!pendingChange&&dialog?.open)dialog.close()
  },[pendingChange])
  async function submit(values:Record<string,string>){
    const body:Record<string,unknown>={}
    let valid=true
    for(const key of fields){
      const raw=key==='password'?values[key]:(values[key]??'').trim()
      const parsed=['skills','categories','issueTypes'].includes(key)
        ? tags.safeParse(raw.split(',').map(s=>s.trim()).filter(Boolean))
        : (rules[key]??z.string().min(2).max(100)).safeParse(raw)
      if(!parsed.success){
        invalid(key,{message:parsed.error.issues[0].message})
        valid=false
      }else body[key]=key==='isActive'?raw==='Active':parsed.data
    }
    if(resource==='agents'&&item)body.skills=Array.isArray(item.skills)?item.skills:[]
    if(resource==='customers'&&item)body.isActive=item.isActive===true
    if(!valid)return
    if(company)body.projectIds=projectIds
    if(item && item.isActive!==undefined && item.isActive!==body.isActive){setPendingChange(body);return}
    await saveBody(body)
  }
  async function saveBody(body:Record<string,unknown>){
    setSavingChange(true)
    try{
      if(item) await api.put('/'+resource+'/'+item._id,body)
      else await api.post('/'+resource,body)
      saved(body)
    }catch(e){
      const response=(e as {response?:{data?:{fields?:Record<string,string[]>}}}).response?.data
      const details=Object.entries(response?.fields??{}).flatMap(([field,messages])=>
        (messages??[]).map(message=>(labels[field]??field)+': '+message))
      setError(details.length?details.join(' '):errorText(e))
    }finally{setSavingChange(false);setPendingChange(undefined)}
  }
  return <dialog ref={modal} onCancel={event=>{
    if(event.target!==event.currentTarget)return
    if(newProject){event.preventDefault();openProject(false)}
    else close()
  }} className={'rounded-xl p-6 text-slate-900 backdrop:bg-slate-900/40 '+(newProject?'w-11/12 max-w-4xl':'w-[460px] max-w-[95vw]')}>
    <div className="flex items-center justify-between mb-4"><h3 className="font-semibold text-lg">{item?'Edit':'Add'} {({companies:'company',customers:'customer',agents:'agent',departments:'department',projects:'project'})[resource]}</h3>
    <button aria-label="Close" onClick={()=>newProject?openProject(false):close()}><X size={20}/></button></div>
    <form noValidate className="space-y-4" hidden={newProject} onSubmit={handleSubmit(submit)}>
      {fields.map(key=>{
        const related=key==='companyId'||key==='departmentId'
        const choices=key==='availability'?['Available','Busy','Unavailable','Away']:key==='onLeave'?['No','Yes']:key==='status'?['Active','On hold','Completed']:key==='isActive'?['Inactive','Active']:null
        const value=key==='onLeave'?(item?.onLeave?'Yes':'No'):related?(item?.[key] as Entry)?._id:display(item?.[key]??(key==='workloadLimit'?10:key==='isActive'&&resource==='departments'?'Active':''))
        return <div key={key}><label htmlFor={key}>{labels[key]}</label>
          {related||choices?<select id={key} {...register(key,{onChange:()=>{
            if(key==='companyId'){setProjects([]);notifyProject('')}
          }})} defaultValue={value||choices?.[0]||''}>
            {choices?choices.map(v=><option key={v}>{v}</option>):<><option value="">{key==='departmentId'?'No department':'Select…'}</option>
            {options.map(v=><option disabled={source==='departments'&&v.isActive===false} key={v._id} value={v._id}>{display(v)}</option>)}</>}
          </select>:key==='description'?<textarea id={key} rows={3} {...register(key)} defaultValue={value}/>:
          <input id={key} {...register(key)} defaultValue={value} autoComplete={key==='password'?'new-password':'off'}
            type={key==='password'?'password':'text'} placeholder={['skills','categories','issueTypes'].includes(key)?'Separate with commas':key==='password'?'At least 12 characters':''}/>}
          {errors[key]&&<small>{errors[key]?.message}</small>}</div>
      })}
      {resource==='customers'&&<fieldset className="rounded-lg border p-3">
        <legend className="px-1 font-semibold">Company Project Association</legend>
        {item&&company&&<p className="mb-2 text-sm">{company.companyName}</p>}
        {company?<CompanyProjects key={company._id} companyId={company._id} selected={projectIds} select={setProjects}
          creating={newProject} create={()=>openProject(true)}/>:<p>Choose a company to see its projects.</p>}
        {projectNotice&&<p role="status" className="mt-2 text-green-700">{projectNotice}</p>}
      </fieldset>}
      {resource==='departments'&&<p className="text-xs">Each listed issue type applies to every listed category. Separate entries with commas. Edit Support agents to add, transfer or remove members.</p>}
      {resource==='agents'&&<p className="text-xs">To deactivate this agent, set Status to Inactive and save. Reassign any active tickets first. Select No department to remove department membership.</p>}
      {resource==='companies'&&<p className="text-xs">Verify the company and contact before activation. Customer accounts must also be activated individually.</p>}
      {error&&<small role="alert">{error}</small>}
      <button className="primary" disabled={isSubmitting || (source==='companies'&&!options.length)}>{isSubmitting?'Saving…':'Save changes'}</button>
    </form>
    <dialog ref={confirmation} aria-label="Confirm status change" onCancel={event=>{event.preventDefault();event.stopPropagation();if(!savingChange)setPendingChange(undefined)}}
      className="m-auto w-11/12 max-w-md rounded-xl border bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/50">
      <h3 className="text-lg font-semibold">Confirm status change</h3>
      <p className="mt-2 text-sm text-slate-600">Set {item?display(item):'this account'} to {pendingChange?.isActive?'Active':'Inactive'}?</p>
      <div className="mt-5 flex justify-end gap-3"><button type="button" className="rounded-lg border px-4 py-2" disabled={savingChange} onClick={()=>setPendingChange(undefined)}>Cancel</button>
        <button type="button" className="primary !w-auto px-4" disabled={savingChange} onClick={()=>{if(pendingChange)void saveBody(pendingChange)}}>{savingChange?'Saving…':'Confirm'}</button></div>
    </dialog>
    {newProject&&company&&<Suspense fallback={<p>Loading project form…</p>}>
      <ProjectEditor lockedCompany={{_id:company._id,companyName:company.companyName??''}} done={id=>{
        openProject(false)
        if(id){
          setProjects(previous=>previous.includes(id)||previous.length>=100?previous:[...previous,id])
          notifyProject('Project created for '+company.companyName+'.')
        }
      }}/>
    </Suspense>}
  </dialog>
}

function CompanyProjects({companyId,selected,select,creating,create}:{companyId:string,selected:string[],
  select:(ids:string[])=>void,creating:boolean,create:()=>void}){
  const [page,go]=useState(1)
  const projects=useResource<{items:{_id:string,projectName:string,projectKey:string}[],total:number}>(
    creating?undefined:'/projects?companyId='+companyId+'&page='+page)
  return <div className="space-y-2">
    <p className="text-xs">Select the projects this customer can open in their portal.</p>
    {!projects.data?<Loading error={projects.error} reload={projects.reload}/>:<>
      {!projects.data.total&&<p>No projects are associated with this company yet.</p>}
      {projects.data.items.map(project=><label key={project._id} className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 !h-4 !w-4" checked={selected.includes(project._id)}
          disabled={selected.length>=100&&!selected.includes(project._id)}
          onChange={e=>select(e.target.checked?[...selected,project._id]:selected.filter(id=>id!==project._id))}/>
        <span>{project.projectName} <span className="text-xs text-slate-500">· {project.projectKey}</span></span>
      </label>)}
      {projects.data.total>10&&<Pages page={page} go={go} total={projects.data.total}/>}
    </>}
    <button type="button" className="text-blue-700" onClick={create}>
      {projects.data?.total===0?'Create first project':'Create project for this company'}
    </button>
  </div>
}
