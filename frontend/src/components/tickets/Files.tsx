import {useState} from 'react'
import {Paperclip} from 'lucide-react'
import {api} from '../../services/api'
import {ConfirmAction} from '../common/ConfirmAction'

export type Attachment={_id:string,originalName:string,size:number,uploadedBy?:string,visibility?:string}
export function uploadBody(data:Record<string,string|number|boolean|undefined>,files:File[]){
  const body=new FormData()
  for(const [key,value] of Object.entries(data))if(value!==undefined)body.append(key,String(value))
  files.forEach(file=>body.append('files',file))
  return body
}

export function Upload({select,required=false,label}:{select:(files:File[])=>void,required?:boolean,label?:string}){
  const [error,fail]=useState('')
  return <div>
    <label>{label??(required?'Supporting evidence (public)':'Attachments')}
      <input type="file" multiple required={required} accept=".pdf,.png,.jpg,.jpeg,.txt"
        className="mt-1 !h-auto !p-2 text-xs file:mr-2 file:border-0 file:rounded file:bg-blue-50 file:text-blue-700 file:p-2"
        onChange={e=>{
          const files=Array.from(e.target.files||[])
          const invalid=files.length>3||files.some(f=>!f.size||f.size>5242880||f.name.length>150||
            !/\.(pdf|png|jpe?g|txt)$/i.test(f.name)||!['application/pdf','image/png','image/jpeg','text/plain'].includes(f.type))
          if(invalid)e.target.value=''
          fail(invalid?'Choose up to three nonempty supported files, each 5 MB or less.':'')
          select(invalid?[]:files)
        }}/>
    </label>
    <p className="text-xs">PDF, PNG, JPEG or TXT · 3 files · 5 MB each</p>
    {error&&<small role="alert">{error}</small>}
  </div>
}

export function Downloads({path,files,segment='attachments',removable,removed}:{
  path:string,files:Attachment[],segment?:string,removable?:(file:Attachment)=>boolean,removed?:()=>void
}){
  const [error,fail]=useState('')
  const [notice,notify]=useState('')
  const [removal,remove]=useState<Attachment>()
  async function download(file:Attachment){
    fail('')
    try{
      const {data}=await api.get(path+'/'+segment+'/'+file._id,{responseType:'blob'})
      const link=document.createElement('a')
      link.href=URL.createObjectURL(data)
      link.download=file.originalName
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    }catch{fail('Download failed. Check your access and try again.')}
  }
  return <div>{files.map(f=><div className="mt-2 flex items-center gap-3" key={f._id}>
    <button type="button" onClick={()=>download(f)} className="flex items-center gap-2 text-left text-sm text-blue-700 hover:underline">
      <Paperclip size={15}/><span className="break-all">{f.originalName} · {Math.ceil(f.size/1024)} KB</span>
    </button>
    {removable?.(f)&&<button type="button" className="text-sm text-red-700" onClick={()=>remove(f)}>Remove</button>}
  </div>)}
    {error&&<small role="alert">{error}</small>}
    {notice&&<p role="status" className="text-sm text-green-700">{notice}</p>}
    {removal&&<ConfirmAction title={'Remove '+removal.originalName+'?'} label="Remove file"
      impact="This removes the stored file. The associated ticket or project history is preserved."
      confirm={()=>api.delete(path+'/'+segment+'/'+removal._id)} close={()=>remove(undefined)}
      done={()=>{remove(undefined);notify('File removed.');removed?.()}}/>}
  </div>
}
