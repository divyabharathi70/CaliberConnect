import {useState} from 'react'
import {api,errorText} from '../../services/api'

export function Availability({current}:{current?:string}){
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  async function change(status:string){
    wait(true);fail('')
    try{await api.patch('/agents/availability',{status})}
    catch(e){fail(errorText(e))}
    finally{wait(false)}
  }
  return <div className="mb-4">
    <label htmlFor="availability" className="text-xs text-blue-100">My availability</label>
    <select id="availability" className="text-slate-800 bg-white" value={current||'Offline'} disabled={busy||!current||current==='Offline'}
      onChange={e=>change(e.target.value)}>
      <option value="Offline" disabled>Connecting…</option>
      {['Available','Busy','Unavailable','Away'].map(label=><option key={label}>{label}</option>)}
    </select>
    {error&&<div className="text-xs text-red-200" role="alert">{error}</div>}
  </div>
}
