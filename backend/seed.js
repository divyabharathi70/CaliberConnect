import bcrypt from 'bcrypt'
import mongoose from 'mongoose'
import { connect } from './config/db.js'
import {demoAccountsEnabled} from './config/demo.js'
import { Company, User } from './models/accounts.js'
import {demoAgentEmails} from './services/demoAgents.js'
import { login } from './validators/auth.js'
if(!demoAccountsEnabled())throw Error('Demo accounts require a configured development database')
const {password} = login.parse({email:'seed@caliberconnect.test',password:process.env.SEED_PASSWORD})
await connect()
try {
  const company = await Company.findOneAndUpdate({key:'abc technologies'},
    {$setOnInsert:{companyName:'ABC Technologies',isActive:true,contactEmail:'customer@caliberconnect.test'}},
    {returnDocument:'after',upsert:true})
  if(!company.isActive || company.contactEmail!=='customer@caliberconnect.test') throw Error('Seed company conflict')
  const hash=await bcrypt.hash(password,12)
  for(const [name,alias,role] of [['Customer','customer','CUSTOMER'],['Customer 2','customer2','CUSTOMER'],['Admin','admin','ADMIN']]){
    const email=alias+'@caliberconnect.test'
    await User.updateOne({email},{$set:{password:hash},$setOnInsert:{name,email,role,isActive:true,
      companyId:role==='CUSTOMER'?company.id:undefined}},{upsert:true})
  }
  const demoAgentPattern=/^agent\.[a-f0-9]{24}\.\d+@caliberconnect\.test$/
  await User.updateMany({role:'SUPPORT_AGENT',isActive:true,$or:[{email:{$in:demoAgentEmails}},{email:demoAgentPattern}]},{$set:{password:hash}})
} finally { await mongoose.disconnect() }
