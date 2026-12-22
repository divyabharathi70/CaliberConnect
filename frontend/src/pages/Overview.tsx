import {useLive} from '../services/live'
import {Link} from 'react-router-dom'
import {BarChart,Bar,ResponsiveContainer,XAxis,YAxis,Tooltip,CartesianGrid,LineChart,Line} from 'recharts'
import {useResource} from '../hooks/useResource'
import {Loading} from '../components/common/Support'
import {Badge,date,title,type Ticket} from '../components/tickets/Tickets'
import type {Account} from '../services/api'
type Row={name:string,value:number}
type Data={departments?:{name:string,agents:number,available:number,active:number,unassigned?:number}[],company?:string,myDepartment?:string,total:number,counts:Record<string,number>,deadlines:Record<string,number>,
  statuses:Row[],priorities:Row[],categories:Row[],workload:Row[],volume:Row[],
  customers:number,agents:number,pendingRegistrations?:number,compliance:number|null,averageHours:number|null,recent:Ticket[],
  activity:{id:string,number:string,action:string,time:string}[],alerts:{_id:string,title:string,ticketId:string,number:string}[]}

function Chart({name,rows,line=false}:{name:string,rows:Row[],line?:boolean}){
  const height=line?225:Math.max(180,rows.length*44)
  return <div className="panel min-w-0"><h3>{name}</h3>
    {!rows.length?<p className="py-12 text-center">No activity to chart yet.</p>:
    <ResponsiveContainer width="100%" height={height}>
      {line?<LineChart data={rows} margin={{left:0,right:24,top:12}}>
        <CartesianGrid vertical={false} stroke="#e5eaf1"/><XAxis dataKey="name" fontSize={11} tickFormatter={s=>String(s).slice(5)}/>
        <YAxis allowDecimals={false} width={30}/><Tooltip/><Line name="Tickets" dataKey="value" stroke="#2563eb" strokeWidth={2} isAnimationActive={false}/>
      </LineChart>:<BarChart data={rows} layout="vertical" margin={{right:20}}>
        <XAxis type="number" allowDecimals={false} fontSize={11}/>
        <YAxis type="category" width={120} interval={0} fontSize={11} dataKey="name" tickFormatter={v=>v.length>19?v.slice(0,18)+'…':v}/>
        <Tooltip/><Bar name="Tickets" dataKey="value" fill="#2563eb" radius={[0,4,4,0]} barSize={15} isAnimationActive={false}/>
      </BarChart>}
    </ResponsiveContainer>}
  </div>
}

export default function Overview({user,reports}:{user:Account,reports:boolean}){
  const {data:d,error,reload}=useResource<Data>('/overview',30000)
  const admin=user.role==='ADMIN',agent=user.role==='SUPPORT_AGENT'
  const projects=useResource<{total:number,active:number,completed:number,onHold:number,tickets:number,open:number,resolved:number}>(
    admin?'/projects/summary':'/projects?limit=1',admin?30000:0)
  useLive('project:updated',()=>{if(admin)projects.reload()})
  useLive('agent:availabilityChanged',reload)
  if(!d)return <Loading error={error} reload={reload}/>
  const metrics:Record<string,string|number>={
    [agent?'Assigned to me':'Total tickets']:d.total,
    [agent?'New assignments':'Open']:d.counts[agent?'ASSIGNED':'OPEN']||0,
    'In progress':d.counts.IN_PROGRESS||0,'Waiting for customer':d.counts.WAITING_FOR_CUSTOMER||0,
    Resolved:d.counts.RESOLVED||0
  }
  if(admin||agent)Object.assign(metrics,{'Due within 10 min':d.deadlines.soon||0,Overdue:d.deadlines.late||0})
  if(admin)Object.assign(metrics,{Customers:d.customers,Agents:d.agents,'Pending registrations':d.pendingRegistrations||0,
    'Avg. resolution':d.averageHours===null?'—':d.averageHours+' h',
    'Response compliance':d.compliance===null?'—':d.compliance+'%'})
  return <>
    <div className="flex gap-4 flex-wrap justify-between items-center"><div><h2>{reports?'Support reports':'Welcome, '+user.name}</h2>
      <p>{d.company?d.company+' · Track your support requests.':agent?'Your assigned tickets and deadlines':'All customer companies · All time'}</p></div>
      <Link className="primary !w-auto px-4" to={admin||agent?'/workspace/sla':'/workspace/tickets/new'}>{admin||agent?'Review deadlines':'Create new ticket'}</Link>
    </div>
    <dl className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">{Object.entries(metrics).map(([label,v])=>
      <div className="rounded-xl bg-white border p-4" key={label}><dt className="text-xs text-slate-500">{label}</dt>
        <dd className={'font-semibold mt-1 text-2xl '+(label==='Overdue'?'text-red-600':'text-[#142B4A]')}>{v}</dd></div>)}</dl>
    {admin&&projects.data&&<div className="panel"><h3>Project statistics</h3>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.entries({'Total projects':projects.data.total,Active:projects.data.active,Completed:projects.data.completed,
          'On hold':projects.data.onHold,'Project tickets':projects.data.tickets,'Open project tickets':projects.data.open,
          'Resolved project tickets':projects.data.resolved}).map(([label,value])=><div key={label}><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl><Link to="/workspace/projects">View projects</Link></div>}
    {admin&&!!d.pendingRegistrations&&<Link className="inline-block rounded-lg bg-amber-50 px-4 py-3 text-amber-900" to="/workspace/customer-requests">Review pending customer registrations →</Link>}
    {agent&&<div className="panel"><h3>My department · {d.myDepartment||'Unassigned'}</h3>
      <div className="flex flex-wrap gap-4">
        <Link to="/workspace/tickets?mine=true">My assigned tickets</Link>
        <Link to="/workspace/tickets?kind=project">Project-related tickets</Link>
        <Link to="/workspace/tickets?kind=general">General support tickets</Link>
        <Link to="/workspace/tickets?status=RESOLVED">Resolved tickets</Link>
      </div></div>}
    {admin&&d.departments&&<section className="panel block min-w-0">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3"><h3>Department workload</h3>
        <Link to="/workspace/tickets?unassigned=true">{d.departments.reduce((s,row)=>s+(row.unassigned||0),0)} unassigned tickets →</Link></div>
      <table className="w-full table-fixed text-left text-xs sm:text-sm [&_td]:!min-w-0 [&_th]:!min-w-0 [&_th]:!whitespace-normal [&_td]:!px-1.5 [&_th]:!px-1.5 sm:[&_td]:!px-3 sm:[&_th]:!px-3">
        <thead><tr>
          <th scope="col" className="w-[32%]">Department</th>
          {['Agents','Available','Active tickets','Unassigned'].map(label=><th scope="col" key={label} className="text-right">{label}</th>)}
        </tr></thead>
        <tbody>{d.departments.map(row=><tr key={row.name}>
          <td>{row.name}</td>
          <td className="text-right">{row.agents}</td>
          <td className="text-right">{row.available}</td>
          <td className="text-right">{row.active}</td>
          <td className="text-right">{row.unassigned??0}</td>
        </tr>)}</tbody>
      </table></section>}
    {!reports&&<div className="grid xl:grid-cols-[2fr_1fr] gap-5">
      <div className="panel min-w-0"><div className="flex justify-between"><h3>Recent tickets</h3><Link to="/workspace/tickets">View queue</Link></div>
        {!d.recent.length&&<p>No tickets yet.</p>}
        {d.recent.map(t=><Link key={t._id} className="flex flex-wrap items-center gap-3 border-t py-3" to={'/workspace/tickets/'+t._id}>
          <div className="flex-1 min-w-36 break-words"><p className="text-xs">{t.ticketNumber}</p>{t.subject}
            {agent&&<p className="text-xs">{t.departmentId?.name} · {t.category} · {t.issueType}<br/>
              {t.assignedAt&&'Assigned '+date(t.assignedAt)+' · '}{t.firstResponseAt?'Responded':'Reply by '+date(t.responseDeadline)}
              {t.resolutionDeadline&&' · Resolve by '+date(t.resolutionDeadline)}</p>}
            {(admin||agent)&&<p className="text-xs">{t.assignmentType&&title(t.assignmentType)}</p>}
          </div><Badge value={t.priority}/><Badge value={t.status}/></Link>)}
      </div>
      <div className="panel"><h3>Recent activity</h3>
        {!d.activity.length&&<p>No changes yet.</p>}
        {d.activity.map(a=><div key={a.id} className="mb-3"><Link to={'/workspace/tickets/'+a.id}>{a.number}</Link> · {a.action}<p className="text-xs">{date(a.time)}</p></div>)}
        <h3>Unread on recent tickets</h3>{!d.alerts.length&&<p>No unread alerts.</p>}
        {d.alerts.map(a=><Link className="block py-1" key={a._id} to={'/workspace/tickets/'+a.ticketId}>{a.title} · {a.number}</Link>)}
      </div>
    </div>}
    <div className="grid lg:grid-cols-2 gap-5">
      <Chart name="Volume · latest 30 days with tickets (UTC)" rows={d.volume} line/>
      <Chart name="Ticket status" rows={d.statuses.map(v=>({...v,name:title(v.name)}))}/>
      {admin&&<><Chart name="Priority" rows={d.priorities}/><Chart name="Technical category" rows={d.categories}/><Chart name="Active tickets by agent" rows={d.workload}/></>}
    </div>
    {admin&&<p className="text-xs">Response compliance includes tickets already answered or past their first response deadline. Average resolution uses resolved and closed tickets.</p>}
  </>
}
