import {useRef,useState} from 'react'
import {useResource} from '../../hooks/useResource'
import {useLive} from '../../services/live'
import {Loading} from '../common/Support'

type Candidate={_id:string,name:string,department:string,skills:string[],workload:number,limit:number,eligible:boolean,status:string}
type Roster={agents:Candidate[],departments:{_id:string,name:string}[],suggestion:string|null}
type Props={id:string,department?:string,reassign:boolean,submit:(body:Record<string,string|boolean>)=>void}

export default function Assignment({id,department,reassign,submit}:Props){
  const dialog=useRef<HTMLDialogElement>(null)
  const {data,error,reload}=useResource<Roster>('/assignment-options/'+id,30000)
  const [target,select]=useState(department||'')
  const [override,allow]=useState(false)
  const [agent,choose]=useState('')
  const [reason,explain]=useState('')
  useLive('agent:availabilityChanged',reload)
  if(!data)return <Loading error={error} reload={reload}/>
  const valid=data.departments.some(d=>d._id===target)
  const candidates=data.agents.filter(a=>valid&&(override?a.department!==target:a.department===target))
  const eligible=candidates.filter(a=>a.eligible)
  const selected=eligible.find(a=>a._id===agent)
  const required=reassign||override||!!department&&department!==target
  const team=(id:string)=>data.departments.find(d=>d._id===id)?.name
  return <form className="border-t pt-4 space-y-3" onSubmit={e=>{
    e.preventDefault()
    if(selected)dialog.current?.showModal()
  }}>
    <label>Destination department<select required value={valid?target:''} onChange={e=>{select(e.target.value);allow(false);choose('')}}>
      <option value="">Choose department</option>
      {data.departments.map(d=><option key={d._id} value={d._id}>{d.name}</option>)}
    </select></label>
    <label className="flex items-center gap-2"><input type="checkbox" className="!w-4 !h-4" checked={override}
      onChange={e=>{allow(e.target.checked);choose('')}}/>Override with an agent from another department</label>
    <div className="rounded-lg bg-blue-50 p-3 text-sm">
      <div className="flex justify-between"><strong>{eligible.length} eligible</strong>
        <button type="button" onClick={reload} className="text-blue-700">Refresh</button></div>
      {!valid?<p>Choose an active department.</p>:!eligible.length?<p>No available agent below capacity. Check membership and availability.</p>:
        !override&&<button type="button" className="text-blue-700" onClick={()=>choose(eligible[0]._id)}>Select suggested agent · {eligible[0].name}</button>}
    </div>
    <label>Support agent<select required value={selected?agent:''} onChange={e=>choose(e.target.value)}>
      <option value="">Select an agent</option>
      {candidates.map(a=><option disabled={!a.eligible} key={a._id} value={a._id}>{a.name} · {override?team(a.department)+' · ':''}{a.status} · {a.workload}/{a.limit}</option>)}
    </select></label>
    {selected&&<p className="text-xs">{selected.skills.join(' · ')}</p>}
    {required&&<label>Reason for transfer<textarea required maxLength={500} value={reason} onChange={e=>explain(e.target.value)}/></label>}
    <button className="primary" disabled={!selected||required&&!reason.trim()}>{reassign?'Reassign':'Assign'}</button>
    <dialog ref={dialog} className="w-[420px] rounded-xl p-6 space-y-4 backdrop:bg-slate-900/40">
      <h3>Confirm {reassign?'reassignment':'assignment'}</h3>
      <p>{team(target)} · {selected?.name||'Agent no longer available'}</p>
      {override&&<p>Cross-department override from {selected&&team(selected.department)}</p>}
      {required&&<p>{reason}</p>}
      <div className="flex gap-3"><button type="button" onClick={()=>dialog.current?.close()}>Cancel</button>
        <button className="primary" type="button" disabled={!selected} onClick={()=>{
          dialog.current?.close()
          if(selected)submit({departmentId:target,agentId:selected._id,override,...(required?{reason:reason.trim()}:{})})
        }}>Confirm and notify</button></div>
    </dialog>
  </form>
}
