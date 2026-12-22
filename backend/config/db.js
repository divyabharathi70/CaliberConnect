import {Policy,Incident,KnowledgeArticle} from '../models/support.js'
import {Notification} from '../models/notification.js'
import { Department, Project } from '../models/directory.js'
import {Feedback,Comment,CustomerFeedback} from '../models/conversation.js'
import {Ticket} from '../models/ticket.js'
import mongoose from 'mongoose'
import { env } from './env.js'
import { Company, User } from '../models/accounts.js'

export async function connect() {
  if(process.env.NODE_TEST_CONTEXT && (!/^mongodb:\/\/127\.0\.0\.1:27017\/caliber_test_[a-f0-9-]+$/.test(env.MONGODB_URI)||env.MONGODB_URI!==process.env.MONGODB_URI)) throw Error('Test database required')
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
  await Promise.all([Policy.init(),Incident.init(),KnowledgeArticle.init(),Notification.init(),Company.init(), User.init(), Department.init(), Project.init(),Ticket.init(),Feedback.init(),CustomerFeedback.init(),Comment.init()])
}
mongoose.connection.on('error', () => console.error('Database connection error'))






