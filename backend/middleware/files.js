import multer from 'multer'
import {randomUUID} from 'node:crypto'
import {rateLimit} from 'express-rate-limit'
import {Attachment} from '../models/conversation.js'
import {check} from './auth.js'

const parse=multer({storage:multer.memoryStorage(),limits:{
  files:3,fileSize:5*1024*1024,fields:12,fieldSize:24000,parts:16
}}).array('files',3)
const limiter=rateLimit({windowMs:60000,limit:12,keyGenerator:req=>req.user.id,
  message:{message:'Too many uploads. Try again in one minute.'}})
export function upload(req,res,next){
  if(!req.is('multipart/form-data'))return next()
  limiter(req,res,()=>parse(req,res,error=>{
    if(error)return res.status(error.code==='LIMIT_FILE_SIZE'?413:400).json({message:'Upload up to three files, 5 MB each.'})
    next()
  }))
}

function validate({originalname:name,mimetype,buffer}){
  check(name.length<=150 && !/[\\/\x00-\x1f\x7f]/.test(name),400,'Invalid filename')
  const ext=name.toLowerCase().split('.').pop()
  const signature=buffer.subarray(0,8).toString('hex')
  const valid=buffer.length && name.includes('.') && (
    (ext==='pdf' && mimetype==='application/pdf' && signature.startsWith('255044462d')) ||
    (ext==='png' && mimetype==='image/png' && signature==='89504e470d0a1a0a') ||
    (['jpg','jpeg'].includes(ext) && mimetype==='image/jpeg' && signature.startsWith('ffd8ff')) ||
    (ext==='txt' && mimetype==='text/plain' && !buffer.includes(0) && isText(buffer))
  )
  check(valid,400,'Use a nonempty PDF, PNG, JPEG or UTF-8 text file matching its extension.')
}
function isText(buffer){
  try{new TextDecoder('utf-8',{fatal:true}).decode(buffer);return true}catch{return false}
}

export const publicFiles={path:'attachments',match:{removedAt:null},select:'originalName mimeType size uploadedBy visibility'}
export async function withFiles(req,owner,visibility,save){
  const files=req.files??[]
  files.forEach(validate)
  const reference=typeof owner==='string'?{ticketId:owner}:owner
  const docs=files.map(file=>new Attachment({...reference,visibility,uploadedBy:req.user.id,
    storedName:randomUUID(),originalName:file.originalname,size:file.size,mimeType:file.mimetype,content:file.buffer}))
  const ids=docs.map(doc=>doc._id)
  try{
    for(const doc of docs)await doc.save()
    return await save(ids)
  }catch(error){
    if(ids.length)await Attachment.deleteMany({_id:{$in:ids}})
    throw error
  }
}
