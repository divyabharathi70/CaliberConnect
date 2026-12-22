import {seedAgents} from './services/demoAgents.js'
import mongoose from 'mongoose'
import {connect} from './config/db.js'
import {demoAccountsEnabled} from './config/demo.js'
import {Department} from './models/directory.js'

if(!demoAccountsEnabled())throw Error('Demo routing requires a configured development database')
const examples=[
  ['Hardware Engineering','PCB Design Issue','PCB Validation Failure','Component Failure','Hardware Compatibility','Device Malfunction'],
  ['Software Development','Application Bug','Software Installation Issue','Application Performance','Firmware Issue','Software Configuration'],
  ['API & Integration','API Integration Failure','API Authentication Error','API Response Error','Third-party Integration Failure'],
  ['Network & Infrastructure','Network Connectivity','Server Unavailable','Network Configuration','Infrastructure Failure'],
  ['Database Administration','Database Connection Failure','Data Retrieval Error','Database Performance','Data Synchronization Issue'],
  ['Customer Operations','Account Access Issue','Login Problem','User Configuration','General Support Request']
]
try{
  await connect()
  for(const [name,...issueTypes] of examples){
    if(await Department.exists({$or:[{name},{categories:name}]}))continue
    await Department.create({name,categories:[name],issueTypes,isActive:true})
    console.log('Created',name)
  }
  if(process.argv.includes('--agents'))await seedAgents(process.env.SEED_PASSWORD)
}finally{
  await mongoose.disconnect()
}
