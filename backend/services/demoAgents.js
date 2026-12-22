import bcrypt from 'bcrypt'
import {User} from '../models/accounts.js'
import {Department} from '../models/directory.js'
import {login} from '../validators/auth.js'

const first='Anika Rohan Mira Arjun Priya Dev Nisha Kiran Asha Ravi Maya Neil'.split(' ')
const last='Shah Rao Iyer Kapoor Nair Menon Roy Kumar Das Patel Sen Mehta'.split(' ')
const aliases=new Map([
  ['Hardware Engineering','hardware'],['Software Development','software'],
  ['API & Integration','api'],['Network & Infrastructure','network'],
  ['Database Administration','database'],['Customer Operations','operations']
])
export const demoAgentEmails=[...aliases.values()].map(alias=>alias+'@caliberconnect.test')

export async function demoAccounts(){
  const demoUsers=[
    {role:'ADMIN',email:'admin@caliberconnect.test',label:'Admin'},
    {role:'CUSTOMER',email:'customer@caliberconnect.test',label:'Customer'},
    {role:'CUSTOMER',email:'customer2@caliberconnect.test',label:'Customer 2'},
    {role:'CUSTOMER',email:'diya@gmail.com',label:'Diya (Customer)'}
  ]
  const roles=demoUsers.map(({role,email})=>({role,email}))
  const accounts=await User.find({isActive:true,$or:[...roles,{role:'SUPPORT_AGENT',$or:[
    {email:{$in:demoAgentEmails}},{email:/^agent\.[a-f0-9]{24}\.\d+@caliberconnect\.test$/}
  ]}]}).select('email role departmentId').populate('departmentId','name isActive').lean()
  const entries=[]
  for(const {email,label} of demoUsers){
    if(accounts.some(user=>user.email===email))entries.push({label,email})
  }
  const byDepartment=new Map()
  for(const account of accounts){
    if(account.role!=='SUPPORT_AGENT'||!account.departmentId||account.departmentId.isActive===false)continue
    const key=String(account.departmentId._id)
    const current=byDepartment.get(key)
    if(!current||demoAgentEmails.includes(account.email)){
      byDepartment.set(key,{label:`${account.departmentId.name} (Agent)`,email:account.email})
    }
  }
  return [...entries,...[...byDepartment.values()].sort((a,b)=>a.label.localeCompare(b.label))]
}

export async function seedAgents(password){
  login.shape.password.parse(password)
  const used=new Set(await User.distinct('name'))
  let index=0
  for(const team of await Department.find().sort({name:1})){
    let activeDemoAgents=0
    for(let slot=1;activeDemoAgents<2;slot++){
      const original='agent.'+team.id+'.'+slot+'@caliberconnect.test'
      const alias=slot===1&&aliases.has(team.name)?aliases.get(team.name)+'@caliberconnect.test':null
      const legacy=alias&&await User.exists({email:original,role:'SUPPORT_AGENT',departmentId:team.id})
      const email=legacy?original:alias??original
      const existing=await User.findOne({email}).select('role isActive departmentId')
      if(existing){
        if(existing.role==='SUPPORT_AGENT'&&existing.isActive&&existing.departmentId?.equals(team.id))activeDemoAgents++
        continue
      }
      let name
      do {
        const n=index++
        name=first[n%12]+' '+last[(n+Math.floor(n/12))%12]
        if(n>=144)name+=' '+Math.floor(n/144)
      } while(used.has(name))
      used.add(name)
      await User.updateOne({email},{$setOnInsert:{name,email,departmentId:team._id,
        password:await bcrypt.hash(password,12),role:'SUPPORT_AGENT',availability:'Available',isActive:true,
        createdAt:new Date(),updatedAt:new Date()}},{upsert:true,timestamps:false})
      activeDemoAgents++
    }
    const active=await User.countDocuments({departmentId:team._id,role:'SUPPORT_AGENT',isActive:true})
    console.log(team.name,active,'active agents')
    if(active<2)console.warn('Review moved or disabled demo accounts for',team.name)
  }
}
