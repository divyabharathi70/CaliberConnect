import mongoose from 'mongoose'
const { Schema, model } = mongoose
export const Company = model('Company', new Schema({
  companyName: { type: String, required: true },
  key: { type: String, required: true, unique: true },
  contactEmail: String, phone: String, address: String, website:String, industry:String, companySize:String,
  isActive: { type: Boolean, default: false }
}, { timestamps: true }))

export const User = model('User', new Schema({
  name: { type: String, required: true },
  email: { type: String, unique: true, required: true },
  googleSub:{type:String,unique:true,sparse:true},
  phone: String, designation:String, employeeId:String,
  profileImage:{type:Buffer,select:false},profileImageType:{type:String,select:false},
  password: { type: String, select: false, required: true },
  role: { type: String, enum: ['CUSTOMER','ADMIN','SUPPORT_AGENT'], required: true },
  companyId: { type: Schema.Types.ObjectId, ref: 'Company' },
  selectedProjectIds: {type:[{type:Schema.Types.ObjectId,ref:'Project'}],default:undefined},
  departmentId: { type: Schema.Types.ObjectId, ref: 'Department' },
  availability:{type:String,enum:['Available','Busy','Unavailable','Away'],default:'Available'},
  onLeave:{type:Boolean,default:false},
  workloadLimit:{type:Number,min:1,max:500,default:10},
  skills: [String],
  isActive: { type: Boolean, default: false },
  approvalStatus: { type: String, enum: ['PENDING','APPROVED','REJECTED','SUSPENDED'], default: 'APPROVED' },
  approvedBy:{type:Schema.Types.ObjectId,ref:'User'},approvedAt:Date,
  rejectedBy:{type:Schema.Types.ObjectId,ref:'User'},rejectedAt:Date,rejectionReason:String,
  approvalHistory: [{ status: {type:String, enum:['PENDING','APPROVED','REJECTED','SUSPENDED']}, adminId:{type:Schema.Types.ObjectId,ref:'User'}, reason:String, date:{type:Date,default:Date.now} }],
  sessionVersion: { type: Number, default: 0 }
}, { timestamps: true }))
