import {authenticate} from './middleware/auth.js'
import {knowledge,incidents} from './routes/resources.js'
import monitor from './routes/monitor.js'
import overview from './routes/overview.js'
import operations from './routes/operations.js'
import customerFeedback from './routes/customerFeedback.js'
import profile from './routes/profile.js'
import notifications from './routes/notifications.js'
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import mongoose from 'mongoose'
import { ZodError } from 'zod'
import { env } from './config/env.js'
import tickets from './routes/tickets.js'
import directory from './routes/directory.js'
import projects from './routes/projects.js'
import auth from './routes/auth.js'
const app = express()
app.use(helmet(),(req,res,next)=>{
  res.set('Cache-Control','no-store')
  next()
},cors({origin:env.CLIENT_ORIGIN,credentials:true}),express.json({limit:'40kb'}))
app.use((req,res,next)=>{
  if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.get('origin')&&req.get('origin')!==env.CLIENT_ORIGIN)
    return res.status(403).json({message:'Request origin is not allowed'})
  next()
})
app.use((req,res,next)=>{
  if((req.path.startsWith('/api/auth') || req.path==='/api/health') && Object.keys(req.query).length) return res.status(400).json({message:'Unexpected query'})
  next()
})
app.get('/api/health',(req,res)=>{
  const ready = mongoose.connection.readyState === 1
  res.status(ready?200:503).json({ready,redis:app.locals.store?(app.locals.store.ready?'connected':'fallback'):undefined,notifications:app.locals.notifications})
})
app.use('/api/auth',auth)
app.use('/api/notifications',notifications)
app.use('/api',profile)
app.use('/api/tickets',tickets)
app.use('/api/projects',projects)
app.use('/api/knowledge',authenticate,knowledge)
app.use('/api/incidents',authenticate,incidents)
app.use('/api/sla',authenticate,monitor)
app.use('/api/overview',authenticate,overview)
app.use('/api',customerFeedback)
app.use('/api',operations)
app.use('/api',directory)
app.use((req,res)=>res.status(404).json({message:'Resource not found'}))
app.use((err,req,res,next)=>{
  if(err instanceof ZodError) return res.status(400).json({message:'Check your entries',fields:err.flatten().fieldErrors})
  if(err.code===11000) return res.status(409).json({message:'A record with this email or name already exists.'})
  if(err.type==='entity.parse.failed') return res.status(400).json({message:'Invalid JSON'})
  const status = err.status || 500
  res.status(status).json({message:status>=500?'Service error':err.message})
})
export default app






