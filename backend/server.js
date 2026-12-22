import {once} from 'node:events'
import {startMonitor} from './services/sla.js'
import {createStore} from './config/redis.js'
import {startNotifications} from './config/rabbitmq.js'
import {attachSockets} from './config/socket.js'
import mongoose from 'mongoose'
import app from './app.js'
import { connect } from './config/db.js'
import { env } from './config/env.js'

try {
  await connect()
  const store=createStore()
  app.locals.store=store
  const server = app.listen(env.PORT,'127.0.0.1')
  await once(server,'listening')
  console.log('API listening on '+env.PORT)
  store.start().catch(()=>console.warn('Redis unavailable'))
  const io=attachSockets(server,app)
  const stop=startNotifications(app)
  const stopMonitor=startMonitor(app)
  server.on('error',async error=>{
    console.error('API startup failed',error.code)
    await stopMonitor();await store.stop()
    await stop()
    await mongoose.disconnect()
    process.exitCode=1
  })
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{
    io.close(async()=>{await stopMonitor();await store.stop();await stop();await mongoose.disconnect()})
  })
} catch(error) {
  if(error.code==='EADDRINUSE') {
    console.error(`API startup failed: 127.0.0.1:${env.PORT} is already in use. Check for another server.js process.`)
  } else {
    console.error('API startup failed',error.code || error.name)
  }
  await mongoose.disconnect()
  process.exitCode=1
}




