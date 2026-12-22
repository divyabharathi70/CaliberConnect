import amqp from 'amqplib'
import {randomUUID} from 'node:crypto'
import {env} from './env.js'
import {Ticket} from '../models/ticket.js'
import {Comment} from '../models/conversation.js'
import {Project} from '../models/directory.js'
import {processor} from '../workers/notifications.js'

export async function drain(send){
  for(const Model of [Ticket,Comment,Project]){
    const docs=await Model.collection.find({'pending.eventId':{$exists:true}},
      {projection:{pending:1}}).limit(50).toArray()
    for(const doc of docs){
      for(const job of doc.pending){
        await send(job)
        // Leave version and timestamps unchanged when clearing confirmed jobs.
        await Model.collection.updateOne({_id:doc._id},{$pull:{pending:{eventId:job.eventId}}})
      }
    }
  }
}

export async function openBroker(handle,name='caliber.notifications.v1',delay=5000){
  const connection=await amqp.connect(env.RABBITMQ_URL,{timeout:4000})
  let closed=false
  const pending=new Map(),working=new Set()
  function lost(){
    closed=true
    for(const reject of pending.values())reject(new Error('Broker unavailable'))
    pending.clear()
  }
  connection.on('error',lost)
  connection.on('close',lost)
  try{
    const channel=await connection.createConfirmChannel()
    channel.on('error',lost)
    channel.on('close',lost)
    channel.on('return',msg=>pending.get(msg.properties.messageId)?.(new Error('Queue unavailable')))
    const retry=name+'.retry',dead=name+'.dead'
    await channel.assertQueue(dead,{durable:true})
    await channel.assertQueue(name,{durable:true,deadLetterExchange:'',deadLetterRoutingKey:dead})
    await channel.assertQueue(retry,{durable:true,messageTtl:delay,deadLetterExchange:'',deadLetterRoutingKey:name})
    await channel.prefetch(4)
    function publish(queue,content,attempt=0){
      return new Promise((resolve,reject)=>{
        const messageId=randomUUID()
        const timer=setTimeout(()=>finish(new Error('Publish timeout')),10000)
        function finish(error){
          clearTimeout(timer)
          pending.delete(messageId)
          if(error)reject(error)
          else resolve()
        }
        pending.set(messageId,finish)
        try{
          channel.sendToQueue(queue,content,{messageId,headers:{attempt},mandatory:true,
            contentType:'application/json',persistent:true},finish)
        }catch(error){finish(error)}
      })
    }
    async function consume(msg){
      try{
        await handle(JSON.parse(msg.content.toString()))
      }catch{
        const attempt=Number(msg.properties.headers?.attempt??0)
        const destination=attempt<3?retry:dead
        await publish(destination,msg.content,attempt+1)
        console.warn('Notification processing failed. Routed to',destination)
      }
      channel.ack(msg)
    }
    const {consumerTag}=await channel.consume(name,msg=>{
      if(!msg){lost();return}
      const task=consume(msg).catch(lost).finally(()=>working.delete(task))
      working.add(task)
    },{noAck:false})
    return {
      send:job=>publish(name,Buffer.from(JSON.stringify(job))),
      get closed(){return closed},
      async close(){
        await channel.cancel(consumerTag).catch(()=>{})
        await Promise.allSettled([...working])
        await connection.close().catch(()=>{})
      }
    }
  }catch(error){
    await connection.close().catch(()=>{})
    throw error
  }
}

export function startNotifications(app){
  let stopping=false,timer,broker,running
  const processJob=processor(app.locals.live)
  app.locals.notifications='connecting'
  async function cycle(){
    try{
      if(!broker||broker.closed){
        await broker?.close()
        broker=await openBroker(processJob)
      }
      app.locals.notifications='connected'
      await drain(broker.send)
    }catch{
      if(app.locals.notifications!=='retrying')console.warn('Notification worker unavailable. Retrying in 5 seconds.')
      app.locals.notifications='retrying'
      await broker?.close()
      broker=undefined
    }
    if(!stopping)timer=setTimeout(run,broker?750:5000)
  }
  function run(){running=cycle()}
  run()
  return async()=>{
    stopping=true
    clearTimeout(timer)
    await running
    await broker?.close()
  }
}
