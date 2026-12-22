import {useEffect,useState} from 'react'
import {api,type Account} from '../../services/api'

const scopes={ADMIN:'admin',SUPPORT_AGENT:'agent',CUSTOMER:'customer'}
type Stats={total:number,counts:Record<string,number>}
export default function Summary({user,revision}:{user:Account,revision:number}){
  const [stats,set]=useState<Stats>()
  const [failed,fail]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    api.get<Stats>('/analytics/'+scopes[user.role],{signal:controller.signal})
      .then(({data})=>{set(data);fail(false)})
      .catch(()=>{if(!controller.signal.aborted)fail(true)})
    return ()=>controller.abort()
  },[revision,user.role])
  if(failed)return <p className="mb-4">Ticket totals unavailable.</p>
  if(!stats)return <div className="h-24 mb-5 bg-white animate-pulse rounded-xl"/>
  const agent=user.role==='SUPPORT_AGENT'
  const totals=[
    [agent?'Assigned to me':'Total tickets',stats.total],
    [agent?'New assignments':'Open',stats.counts[agent?'ASSIGNED':'OPEN']],
    ['In progress',stats.counts.IN_PROGRESS],
    ['Waiting for customer',stats.counts.WAITING_FOR_CUSTOMER],
    ['Resolved',stats.counts.RESOLVED]
  ]
  return <dl className="grid grid-cols-2 md:grid-cols-5 bg-white border rounded-xl mb-5" aria-label={agent?'My assigned ticket totals':'Ticket totals before filtering'}>
    {totals.map(([label,count],i)=><div key={label} className="p-4 md:border-r last:border-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={'text-2xl font-semibold mt-1 '+['text-slate-900','text-blue-700','text-amber-700','text-purple-700','text-green-700'][i]}>{count??0}</dd>
    </div>)}
  </dl>
}
