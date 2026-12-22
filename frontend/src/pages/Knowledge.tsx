import {useState} from 'react'
import {useForm} from 'react-hook-form'
import {zodResolver} from '@hookform/resolvers/zod'
import {z} from 'zod'
import {api,errorText,type Account} from '../services/api'
import {useResource} from '../hooks/useResource'
import {Loading,Pages} from '../components/common/Support'
import {ConfirmAction} from '../components/common/ConfirmAction'
import {Pencil,RotateCcw,Trash2} from 'lucide-react'
import {IconAction} from '../components/common/IconAction'
import FilterDropdown from '../components/common/FilterDropdown'

const schema=z.object({
  title:z.string().trim().min(3).max(160),category:z.string().min(1,'Choose a category'),
  content:z.string().trim().min(1).max(9000),
  commonSymptoms:z.string().trim().max(4000),possibleRootCauses:z.string().trim().max(4000),
  link:z.union([z.literal(''),z.url({protocol:/^https?$/}).max(500)]),published:z.boolean()
})
type Values=z.infer<typeof schema>
type Department={_id:string,name:string}
type Article=Omit<Values,'commonSymptoms'|'possibleRootCauses'>&{
  _id:string,createdBy?:string,department?:Department,commonSymptoms?:string,possibleRootCauses?:string
}

function Editor({item,categories,finish}:{item?:Article,categories:string[],finish:(published?:boolean)=>void}){
  const {register,handleSubmit,formState:{errors,isSubmitting}}=useForm<Values>({
    resolver:zodResolver(schema),defaultValues:{published:false,link:'',commonSymptoms:'',possibleRootCauses:'',...item}
  })
  const [error,fail]=useState('')
  async function save(data:Values){
    try{
      if(item)await api.put('/knowledge/'+item._id,data)
      else await api.post('/knowledge',data)
      finish(data.published)
    }catch(e){fail(errorText(e))}
  }
  return <form className="panel space-y-4" onSubmit={handleSubmit(save)}>
    <h3>{item?'Edit article':'New article'}</h3>
    <label>Title<input {...register('title')}/></label>
    <label>Category<select {...register('category')}><option value="">Choose a category</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Common Symptoms<textarea rows={4} maxLength={4000} {...register('commonSymptoms')}/></label>
    <label>Possible Root Causes<textarea rows={4} maxLength={4000} {...register('possibleRootCauses')}/></label>
    <label>Troubleshooting steps<textarea rows={8} {...register('content')}/></label>
    <label>Related resource URL (optional)<input type="url" {...register('link')}/></label>
    <label className="flex gap-2 items-center"><input type="checkbox" className="!w-4 !h-4" {...register('published')}/>Publish to customers</label>
    {Object.entries(errors).map(([key,value])=><small key={key}>{key} — {value.message}</small>)}
    {error&&<small>{error}</small>}
    <div className="flex gap-5"><button disabled={isSubmitting} className="primary !w-auto px-5">Save article</button>
    <button type="button" onClick={()=>finish()}>Cancel</button></div>
  </form>
}

export default function Knowledge({user}:{user:Account}){
  const admin=user.role==='ADMIN'
  const canWrite=admin||user.role==='SUPPORT_AGENT'
  const [page,go]=useState(1)
  const [query,search]=useState('')
  const [category,filter]=useState('')
  const [department,filterDepartment]=useState('')
  const [editing,edit]=useState<Article|null>()
  const [notice,show]=useState('')
  const [deleted,setDeleted]=useState(false)
  const [removal,remove]=useState<Article>()
  const params=new URLSearchParams({page:String(page),search:query})
  if(category)params.set('category',category)
  if(department)params.set('department',department)
  if(deleted)params.set('deleted','true')
  const {data,error,reload}=useResource<{items:Article[],categories:string[],total:number,departments:Department[]}>('/knowledge?'+params,30000)
  const groups=new Map<string,{name:string,articles:Article[]}>()
  for(const article of data?.items??[]){
    const key=article.department?._id??'general'
    if(!groups.has(key))groups.set(key,{name:article.department?.name??'General',articles:[]})
    groups.get(key)?.articles.push(article)
  }
  function finish(published?:boolean){
    edit(undefined)
    if(published!==undefined){
      go(1);filter('');filterDepartment('');search('');reload()
      show(published?'Article published to customers.':'Draft saved.')
    }
  }
  return <>
    <div className="flex flex-wrap gap-4 justify-between items-center"><h2>{deleted?'Deleted articles':'Knowledge base'}</h2>
      <div className="flex flex-wrap items-center gap-4">
        {admin&&editing===undefined&&<button className="text-blue-700" onClick={()=>{setDeleted(!deleted);go(1);show('')}}>
          {deleted?'Back to knowledge base':'View deleted articles'}
        </button>}
        {canWrite&&!deleted&&data&&editing===undefined&&<button className="primary !w-auto px-4" onClick={()=>{edit(null);show('')}}>New article</button>}
      </div>
    </div>
    {notice&&<p role="status">{notice}</p>}
    {editing!==undefined&&data?<Editor item={editing??undefined} categories={data.categories} finish={finish}/>:<>
      <div className="flex flex-wrap items-center justify-between gap-3"><input type="search" className="max-w-md" aria-label="Search articles" placeholder="Search articles, symptoms, or causes" maxLength={100} value={query} onChange={e=>{search(e.target.value);go(1)}}/>
        <div className="ml-auto flex flex-wrap justify-end gap-3">
          <FilterDropdown label="Department" className="!w-auto max-w-xs" value={department} options={[{value:'',label:'All departments'},...(data?.departments??[]).map(team=>({value:team._id,label:team.name})),{value:'general',label:'General'}]} onChange={value=>{go(1);filterDepartment(value)}}/>
          <FilterDropdown label="Category" className="!w-auto max-w-sm" value={category} options={[{value:'',label:'All categories'},...(data?.categories??(category?[category]:[])).map(value=>({value,label:value}))]} onChange={value=>{go(1);filter(value)}}/>
        </div>
      </div>
      {!data?<Loading error={error} reload={reload}/>:<>
        {!data.total&&<p className="panel">No articles found.</p>}
        {[...groups.entries()].sort(([,a],[,b])=>a.name.localeCompare(b.name)).map(([key,group])=><div className="space-y-3" key={key}>
          <h3 className="border-b border-slate-200 pb-2 text-base font-semibold text-slate-700">{group.name}</h3>
          {group.articles.map(a=><details className="panel" key={a._id}>
          <summary className="cursor-pointer font-semibold text-base">{a.title}
            <span className="block text-xs mt-1 font-normal text-slate-500">{a.category}{canWrite&&(a.published?' · Published':' · Draft')}</span></summary>
          <div className="space-y-4 py-5">
            {[
              ['Common Symptoms',a.commonSymptoms],
              ['Possible Root Causes',a.possibleRootCauses],
              ['Troubleshooting Steps',a.content]
            ].map(([heading,body])=>body&&<div key={heading}>
              <h4 className="font-semibold">{heading}</h4>
              <p className="whitespace-pre-wrap break-words">{body}</p>
            </div>)}
          </div>
          {a.link&&<a href={a.link} target="_blank" rel="noopener noreferrer">Related troubleshooting resource ↗</a>}
          <div className="mt-4 flex gap-4">
            {!deleted&&(admin||(canWrite&&a.createdBy===user.id))&&
              <IconAction label={a.published?'Edit article':'Edit draft'} icon={Pencil} onClick={()=>{edit(a);show('')}}/>}
            {admin&&<IconAction label={deleted?'Restore article':'Delete article'} icon={deleted?RotateCcw:Trash2} tone={deleted?'blue':'red'} onClick={()=>remove(a)}/>}
          </div>
          </details>)}
        </div>)}
        <Pages total={data.total} page={page} go={go}/>
      </>}
    </>}
    {removal&&<ConfirmAction title={(deleted?'Restore ':'Delete ')+removal.title+'?'}
      impact={deleted?'Restore the article with its previous publication status.':'Hide this article from the knowledge base and retain it for recovery.'}
      label={deleted?'Restore':'Delete'} close={()=>remove(undefined)}
      confirm={()=>deleted?api.patch('/knowledge/'+removal._id+'/restore'):api.delete('/knowledge/'+removal._id)}
      done={()=>{remove(undefined);show(deleted?'Article restored.':'Article deleted.');go(1);reload()}}/>}
  </>
}
