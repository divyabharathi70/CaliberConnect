import {Building2,Users,Headset,Network,FolderKanban} from 'lucide-react'
export const sections={
  companies:{label:'Companies',icon:Building2,fields:['companyName','contactEmail','phone','address','isActive']},
  customers:{label:'Customers',icon:Users,fields:['name','email','companyId']},
  agents:{label:'Support agents',icon:Headset,fields:['name','email','departmentId','availability','activeTickets','totalTickets','skills','workloadLimit','onLeave','isActive']},
  departments:{label:'Departments',icon:Network,fields:['name','description','categories','issueTypes','isActive','agentCount','ticketCount']},
  projects:{label:'Projects',icon:FolderKanban,fields:['projectName','companyId','description','status']}
}
export type Section=keyof typeof sections
export type Entry={_id:string,name?:string,companyName?:string,[key:string]:unknown}
export const labels:Record<string,string>={
  companyName:'Company name',contactEmail:'Contact email',phone:'Phone',address:'Address',
  isActive:'Status',approvalStatus:'Status',name:'Name',email:'Work email',companyId:'Company',departmentId:'Department',createdAt:'Created date',
  availability:'Availability',activeTickets:'Active tickets',totalTickets:'Total assigned',agentCount:'Agents',
  onLeave:'On leave',workloadLimit:'Active ticket limit',issueTypes:'Issue types',ticketCount:'Tickets',
  skills:'Technical skills',categories:'Technical categories',description:'Description',agents:'Agents',
  projectName:'Project name',projects:'Projects',status:'Project status',password:'Initial password'
}
export function display(value:unknown):string{
  if(Array.isArray(value)) return value.map(display).join(', ')
  if(typeof value==='object' && value) return (value as Entry).companyName || (value as Entry).name || ''
  if(typeof value==='boolean') return value?'Active':'Inactive'
  return String(value??'')
}
