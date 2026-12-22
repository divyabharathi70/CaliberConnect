import {Server} from 'socket.io'
import {env} from './env.js'
import {readSession,cookieToken} from '../middleware/auth.js'
import {Ticket} from '../models/ticket.js'
import {scope} from '../services/tickets.js'
import {canViewProject} from '../services/projects.js'
import {id} from '../validators/directory.js'
import {canAccessCollaboration,findTicketAccess} from '../services/collaboration.js'

const room=id=>'ticket:'+id
const userRoom=id=>'user:'+id
export function attachSockets(server,app){
  const io=new Server(server,{
    cors:{origin:env.CLIENT_ORIGIN,credentials:true},
    allowRequest:(req,done)=>done(null,!req.headers.origin||req.headers.origin===env.CLIENT_ORIGIN),
    maxHttpBufferSize:8192
  })
  const agents=new Map()
  async function verify(socket){
    const {user,payload}=await readSession(cookieToken(socket.handshake.headers.cookie))
    return {user,expires:payload.exp*1000}
  }
  io.use(async(socket,next)=>{
    try{
      const {user,expires}=await verify(socket)
      socket.data={id:user.id,company:String(user.companyId),role:user.role,availability:user.availability,expires}
      next()
    }catch{next(new Error('Sign in again'))}
  })

  function presence(agentId,online,status=online?'Available':'Offline'){
    const written=app.locals.store?.setPresence(agentId,status)
    io.to(userRoom(agentId)).emit('agent:status',{agentId,status})
    for(const socket of io.sockets.sockets.values()){
      if(socket.data.role==='ADMIN')socket.emit('agent:availabilityChanged',{agentId,online,status})
    }
    return written
  }

  io.on('connection',socket=>{
    const {id:userId,role,expires}=socket.data
    socket.join(userRoom(userId))
    const expiry=setTimeout(()=>socket.disconnect(true),Math.max(0,expires-Date.now()))
    if(role==='SUPPORT_AGENT'){
      agents.set(userId,(agents.get(userId)||0)+1)
      if(agents.get(userId)===1)presence(userId,true,socket.data.availability)
    }
    if(role==='ADMIN')socket.emit('agents:online',[...agents.keys()])
    let generation=0
    function leave(){
      generation++
      if(socket.data.room)socket.leave(socket.data.room)
      delete socket.data.room
    }
    socket.on('ticket:leave',leave)
    socket.on('ticket:join',async(ticketId,ack)=>{
      if(typeof ack!=='function')return
      leave()
      const attempt=generation
      try{
        const {user}=await verify(socket)
        const parsed=id.parse(ticketId)
        const ticket=user.role==='SUPPORT_AGENT'?await findTicketAccess(user,parsed):
          await Ticket.exists({...(user.role==='ADMIN'?{}:scope(user)),_id:parsed})
        if(!ticket||attempt!==generation||!socket.connected)return ack({ok:false})
        socket.data.room=room(ticket._id)
        await socket.join(socket.data.room)
        ack({ok:true})
      }catch{ack({ok:false})}
    })
    socket.on('disconnect',()=>{
      clearTimeout(expiry)
      if(role!=='SUPPORT_AGENT')return
      const count=agents.get(userId)-1
      if(count) agents.set(userId,count)
      else {agents.delete(userId);presence(userId,false)}
    })
  })

  // Recheck the current session and ticket scope before sending any identifiers.
  async function deliver(socket,ticketId,events,actor,internal,previous){
    const {user}=await verify(socket)
    if(internal&&user.role==='CUSTOMER')return
    const ticket=await Ticket.findOne({...scope(user),_id:ticketId}).select('ticketNumber version')
    if(!socket.connected)return
    if(!ticket){
      if(previous?.deleted&&user.role==='ADMIN')socket.emit('ticket:updated',{ticketId})
      const wasAgent=user.role==='SUPPORT_AGENT' && (user._id.equals(previous?.agent)||
        user.departmentId?.equals(previous?.department))
      if(socket.rooms.has(room(ticketId))&&user.role!=='ADMIN'){
        socket.leave(room(ticketId))
        socket.emit('ticket:revoked',{ticketId})
      }
      if(wasAgent||(previous?.deleted&&user._id.equals(previous.customer)))socket.emit('queue:refresh')
      return
    }
    const meta={ticketId,version:ticket.version}
    for(const event of events)socket.emit(event,meta)
  }
  app.locals.live={
    directoryChanged(){
      for(const socket of io.sockets.sockets.values()){
        if(socket.data.role==='ADMIN')socket.emit('directory:updated')
      }
    },
    projectAccessChanged(userId){io.to(userRoom(userId)).emit('project:accessChanged')},
    projectChanged(projectId){
      for(const socket of io.sockets.sockets.values()){
        void verify(socket).then(async ({user})=>{
          if(await canViewProject(user,projectId))socket.emit('project:updated',{projectId})
        }).catch(()=>{})
      }
    },
    async availability(id,status){
      if(!agents.has(id))return false
      await presence(id,true,status)
      return true
    },
    read(userId){io.to(userRoom(userId)).emit('notification:read')},
    async notify(userId,item){
      const members=io.sockets.adapter.rooms.get(userRoom(userId))||[]
      for(const member of members){
        const socket=io.sockets.sockets.get(member)
        if(!socket)continue
        try{
          const {user}=await verify(socket)
          const removedRecipient=item.type==='collaborationRemoved'&&String(item.userId)===user.id
          const allowed=removedRecipient|| (item.projectId?await canViewProject(user,item.projectId):String(item.type??'').startsWith('collaboration')
            ?await Ticket.findOne({_id:item.ticketId,deletedAt:null}).then(ticket=>ticket&&canAccessCollaboration(ticket,user))
            :await Ticket.exists({...scope(user),_id:item.ticketId}))
          if(allowed){
            socket.emit('notification:new',{_id:item.id,ticketId:item.ticketId?.toString(),projectId:item.projectId?.toString(),number:item.number,title:item.title,
              replyPreview:item.replyPreview})
          }
        }catch(error){if(error.status===401)socket.disconnect(true)}
      }
    },
    publish(ticket,events,actor,internal=false,previous){
      for(const socket of io.sockets.sockets.values()){
        if(internal&&!socket.rooms.has(room(ticket.id)))continue
        deliver(socket,ticket.id,events,actor,internal,previous).catch(error=>{
          if(error.status===401)socket.disconnect(true)
          else console.error('Live update failed',error.name)
        })
      }
    },
    async collaboration(ticketId,events,recipientId){
      const ticket=await Ticket.findOne({_id:ticketId,deletedAt:null}).select('assignedAgentId collaborators')
      if(!ticket)return
      for(const socket of io.sockets.sockets.values()){
        try{
          const {user}=await verify(socket)
          const targeted=recipientId&&String(recipientId)===user.id
          if(!targeted&&!canAccessCollaboration(ticket,user))continue
          for(const event of events){
            if(event==='collaboration:agent-removed'&&!targeted)continue
            socket.emit(event,{ticketId:String(ticketId)})
          }
        }catch(error){if(error.status===401)socket.disconnect(true)}
      }
    },
    revoke(userId){io.in(userRoom(userId)).disconnectSockets(true)},
    disableCompany(companyId){
      for(const socket of io.sockets.sockets.values()){
        if(socket.data.company===companyId)socket.disconnect(true)
      }
    }
  }
  return io
}



