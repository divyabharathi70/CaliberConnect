import bcrypt from 'bcrypt'
import multer from 'multer'
import {Router} from 'express'
import {z} from 'zod'
import {authenticate,check} from '../middleware/auth.js'
import {User} from '../models/accounts.js'
import {Ticket} from '../models/ticket.js'

const router=Router()
const imageUpload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:5*1024*1024}}).single('file')
const selfRoles=['CUSTOMER','SUPPORT_AGENT']
const activeStatuses=['ASSIGNED','IN_PROGRESS','WAITING_FOR_CUSTOMER','REOPENED']
function self(req){check(selfRoles.includes(req.user.role),403,'Profile editing is not available for this role')}
async function readProfile(userId){
  const user=await User.findById(userId).select('name email phone designation employeeId role companyId departmentId isActive approvalStatus createdAt +profileImage')
    .populate('companyId','companyName').populate('departmentId','name')
  check(user,404,'Profile not found')
  const result={id:user.id,name:user.name,email:user.email,phone:user.phone??'',designation:user.designation??'',role:user.role,
    isActive:user.isActive,createdAt:user.createdAt,hasProfileImage:Boolean(user.profileImage),
    ...(user.role==='CUSTOMER'?{company:user.companyId,approvalStatus:user.approvalStatus}:{employeeId:user.employeeId??'',department:user.departmentId})}
  if(user.role==='SUPPORT_AGENT'){
    const [assigned,resolved]=await Promise.all([
      Ticket.countDocuments({assignedAgentId:user._id,deletedAt:null,status:{$in:activeStatuses}}),
      Ticket.countDocuments({assignedAgentId:user._id,deletedAt:null,status:'RESOLVED'})
    ])
    result.assignedTickets=assigned;result.resolvedTickets=resolved;result.availability=user.availability
  }
  return result
}
router.use(authenticate)
router.get('/profile',async(req,res)=>{self(req);res.json(await readProfile(req.user._id))})
router.patch('/profile',async(req,res)=>{
  self(req)
  const data=z.strictObject({name:z.string().trim().min(2).max(100),phone:z.string().trim().max(40).optional().default(''),
    designation:z.string().trim().max(100).optional().default('')}).parse(req.body)
  await User.updateOne({_id:req.user._id,role:req.user.role},{$set:{name:data.name,phone:data.phone,designation:data.designation}})
  res.json(await readProfile(req.user._id))
})
router.post('/profile/password',async(req,res)=>{
  self(req)
  const data=z.strictObject({currentPassword:z.string().min(1),newPassword:z.string().min(12).max(72)}).parse(req.body)
  const user=await User.findById(req.user._id).select('+password')
  check(await bcrypt.compare(data.currentPassword,user.password),400,'Current password is incorrect')
  check(data.currentPassword!==data.newPassword,422,'Choose a different new password')
  user.password=await bcrypt.hash(data.newPassword,12)
  await user.save()
  res.json({message:'Password changed successfully.'})
})
router.get('/profile/avatar',async(req,res)=>{
  self(req)
  const user=await User.findById(req.user._id).select('+profileImage +profileImageType')
  check(user?.profileImage?.length,404,'No profile picture')
  res.type(user.profileImageType).set('Cache-Control','private, no-store').send(user.profileImage)
})
router.put('/profile/avatar',(req,res,next)=>imageUpload(req,res,error=>{
  if(error)return res.status(error.code==='LIMIT_FILE_SIZE'?413:400).json({message:'Upload one PNG or JPEG image up to 5 MB.'})
  next()
}),async(req,res)=>{
  self(req)
  check(req.file,400,'Choose a profile picture')
  const file=req.file
  const png=file.mimetype==='image/png'&&file.buffer.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
  const jpeg=file.mimetype==='image/jpeg'&&file.buffer.subarray(0,3).toString('hex')==='ffd8ff'
  check(png||jpeg,400,'Use a valid PNG or JPEG image')
  await User.updateOne({_id:req.user._id,role:req.user.role},{$set:{profileImage:file.buffer,profileImageType:file.mimetype}})
  res.json({message:'Profile picture updated.'})
})
export default router
