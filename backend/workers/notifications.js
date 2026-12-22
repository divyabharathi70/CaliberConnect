import nodemailer from 'nodemailer'
import {User} from '../models/accounts.js'
import {Ticket,visibleTicket} from '../models/ticket.js'
import {Project} from '../models/directory.js'
import {canViewProject} from '../services/projects.js'
import {Notification,jobSchema,titles} from '../models/notification.js'
import {enabled} from '../middleware/auth.js'
import {env} from '../config/env.js'

export function processor(live){
  const mail=env.SMTP_URL&&env.SMTP_FROM?nodemailer.createTransport(env.SMTP_URL):null
  return async raw=>{
    const event=jobSchema.parse(raw)
    if('recipientId' in event){
      const [ticket,user]=await Promise.all([
        Ticket.findOne({...visibleTicket,_id:event.ticketId}).select('ticketNumber'),
        User.findOne({_id:event.recipientId,isActive:true}).select('name email role companyId approvalStatus isActive').lean()
      ])
      if(!ticket||!user||!await enabled(user))return
      const labels={collaborationInvited:'Ticket collaboration invitation',collaborationAccepted:'Collaboration invitation accepted',
        collaborationDeclined:'Collaboration invitation declined',collaborationRemoved:'Removed from ticket collaboration',
        collaborationCompleted:'Collaborator completed their investigation',collaborationAllCompleted:'All collaborators completed their investigation'}
      const title=labels[event.type]
      const message=ticket.ticketNumber+' · '+title+(event.reason?' · '+event.reason:'')
      const key={eventId:event.eventId,userId:user._id}
      const record=await Notification.findOneAndUpdate(key,{$setOnInsert:{...key,ticketId:ticket._id,type:event.type,title,
        number:ticket.ticketNumber,message,timestamp:event.timestamp}},
        {upsert:true,returnDocument:'after',includeResultMetadata:true})
      const item=record.value
      if(!record.lastErrorObject.updatedExisting)await live?.notify(String(user._id),item)
      if(mail&&!item.deletedAt&&!item.emailSentAt){
        await mail.sendMail({from:env.SMTP_FROM,to:user.email,subject:message,
          text:message+'\nSign in at '+env.CLIENT_ORIGIN+' to view the ticket.'})
        await Notification.updateOne(key,{emailSentAt:new Date()})
      }
      return
    }
    if('projectId' in event){
      const project=await Project.findOne({_id:event.projectId,deletedAt:null}).select('companyId projectKey')
      if(!project)return
      const roles=[{role:'ADMIN'},{role:'SUPPORT_AGENT'}]
      if(project.companyId)roles.push({role:'CUSTOMER',companyId:project.companyId,selectedProjectIds:project._id})
      const users=await User.find({isActive:true,_id:{$ne:event.actorId},$or:roles})
      for(const user of users){
        if(!await enabled(user)||!await canViewProject(user,project.id))continue
        const key={eventId:event.eventId,userId:user.id}
        const title=event.type==='projectCreated'?'Project created':'Project updated'
        const number=project.projectKey??'PRJ-'+project.id.slice(-12).toUpperCase()
        const record=await Notification.findOneAndUpdate(key,{$setOnInsert:{...key,projectId:project.id,
          type:event.type,title,number,message:number+' · '+title,timestamp:event.timestamp}},
          {upsert:true,returnDocument:'after',includeResultMetadata:true})
        if(!record.lastErrorObject.updatedExisting)await live?.notify(user.id,record.value)
      }
      return
    }
    const {eventId,ticketId,actorId,type,agentId,timestamp}=event
    const query=Ticket.findOne({...visibleTicket,_id:ticketId}).select('customerId assignedAgentId ticketNumber departmentId')
    if(type==='reply')query.populate('departmentId','name')
    const ticket=await query
    if(!ticket)return
    const recipients=[{role:'ADMIN'}]
    if(ticket.customerId&&!/^(response|resolution)(Soon|Late)$/.test(type))recipients.push({role:'CUSTOMER',_id:ticket.customerId})
    if(agentId && ticket.assignedAgentId?.equals(agentId)){
      recipients.push({role:'SUPPORT_AGENT',_id:agentId})
    }
    const users=await User.find({isActive:true,...(['assign','reassign'].includes(type)?{}:{_id:{$ne:actorId}}),$or:recipients})
    for(const user of users){
      if(!await enabled(user))continue
      const key={eventId,userId:user.id}
      let title=user.role==='CUSTOMER'&&['missingRoute','noAgent'].includes(type)?titles.create:titles[type]
      if(type==='reply'&&ticket.departmentId?.name)title+=' · '+ticket.departmentId.name
      const number=ticket.ticketNumber
      const message=number+' · '+title
      const replyPreview=type==='reply'?event.replyPreview:undefined
      const record=await Notification.findOneAndUpdate(key,
        {$setOnInsert:{...key,ticketId,type,title,number,message,timestamp,replyPreview}},
        {upsert:true,returnDocument:'after',includeResultMetadata:true})
      const item=record.value
      if(!record.lastErrorObject.updatedExisting)await live?.notify(user.id,item)
      if(mail&&!item.deletedAt&&!item.emailSentAt){
        await mail.sendMail({from:env.SMTP_FROM,to:user.email,subject:message,
          text:message+'\nSign in at '+env.CLIENT_ORIGIN+' to view the ticket.'})
        await Notification.updateOne(key,{emailSentAt:new Date()})
      }
    }
  }
}

