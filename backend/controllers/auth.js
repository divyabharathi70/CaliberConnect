import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import {randomBytes} from 'node:crypto'
import {OAuth2Client} from 'google-auth-library'
import { Company, User } from '../models/accounts.js'
import { check, enabled, issue, profile, sessionCookieName, sessionCookieOptions } from '../middleware/auth.js'
import {env} from '../config/env.js'
import * as schema from '../validators/auth.js'
import {demoAccounts} from '../services/demoAgents.js'
import {demoAccountsEnabled} from '../config/demo.js'

const googleClient=new OAuth2Client()

export async function register(req,res) {
  const {name,email,password,companyName,phone,designation,companyEmail,companyWebsite,industry,companySize,companyAddress} = schema.register.parse(req.body)
  check(!await User.exists({email}),409,'An account with this email already exists.')
  const hash = await bcrypt.hash(password,12)
  const key=companyName.normalize('NFKC').toLowerCase().replace(/\s+/g,' ')
  let company=await Company.findOne({key})
  if(!company){
    try{company=await Company.create({companyName,phone,contactEmail:companyEmail||email,website:companyWebsite,industry,companySize,address:companyAddress,key})}
    catch(error){if(error.code!==11000)throw error;company=await Company.findOne({key});check(company,409,'Could not find the company registration. Try again.')}
  }
  await User.create({name,email,password:hash,phone,designation,role:'CUSTOMER',companyId:company.id,isActive:false,approvalStatus:'PENDING',approvalHistory:[{status:'PENDING'}]})
  req.app.locals.live?.directoryChanged?.()
  res.status(201).json({message:'Your registration has been submitted successfully. Your account is awaiting admin approval. You will be able to log in once your account is approved.'})
}
const dummy = bcrypt.hashSync('unused login comparison',12)
export async function login(req,res) {
  const {email,password} = schema.login.parse(req.body)
  const user = await User.findOne({email}).select('+password')
  check(await bcrypt.compare(password,user?.password ?? dummy) && user,401,'Invalid email or password')
  checkAccountStatus(user)
  check(await enabled(user),403,'Account pending verification or disabled')
  const token=issue(user)
  const expiresAt=jwt.decode(token)?.exp*1000
  res.cookie(sessionCookieName,token,{...sessionCookieOptions,maxAge:Math.max(0,expiresAt-Date.now())})
  res.json({user:profile(user)})
}

function checkAccountStatus(user){
  if(user.role!=='CUSTOMER')return
  check(user.approvalStatus!=='PENDING',403,'Your registration is awaiting admin approval.')
  check(user.approvalStatus!=='REJECTED',403,'Your registration was rejected. Please contact the administrator.')
  check(user.approvalStatus!=='SUSPENDED',403,'Your account has been suspended. Please contact the administrator.')
  check(user.approvalStatus==='APPROVED',403,'Your account is awaiting admin approval.')
}
function issueSession(res,user){
  const token=issue(user)
  const expiresAt=jwt.decode(token)?.exp*1000
  res.cookie(sessionCookieName,token,{...sessionCookieOptions,maxAge:Math.max(0,expiresAt-Date.now())})
  return res.json({user:profile(user)})
}
export async function demoLogin(req,res){
  check(demoAccountsEnabled(),404,'Resource not found')
  const email=String(req.body?.email||'').trim().toLowerCase()
  check((await demoAccounts()).some(account=>account.email===email),404,'Demo account not found')
  const user=await User.findOne({email,isActive:true})
  check(await enabled(user),403,'Demo account is unavailable')
  return issueSession(res,user)
}
export async function google(req,res){
  const {credential,mode,companyName}=schema.google.parse(req.body)
  check(env.GOOGLE_CLIENT_ID,503,'Google sign in is not configured on this server.')
  let payload
  try{
    const ticket=await googleClient.verifyIdToken({idToken:credential,audience:env.GOOGLE_CLIENT_ID})
    payload=ticket.getPayload()
  }catch{
    check(false,401,'Google sign in could not verify this account. Try again.')
  }
  check(payload?.sub&&payload.email&&payload.email_verified===true,401,'Use a Google account with a verified email address.')
  const email=payload.email.trim().toLowerCase()
  let user=await User.findOne({googleSub:payload.sub})
  if(!user){
    user=await User.findOne({email})
    if(user){
      checkAccountStatus(user)
      check(await enabled(user),403,'Account pending verification or disabled')
      check(!user.googleSub||user.googleSub===payload.sub,409,'This account is already linked to a different Google identity.')
      if(!user.googleSub){
        await User.updateOne({_id:user._id,googleSub:{$exists:false}},{$set:{googleSub:payload.sub}})
        user=await User.findById(user._id)
        check(user?.googleSub===payload.sub,409,'This account was linked to Google at the same time elsewhere. Sign in again.')
      }
    }
  }
  if(user){
    checkAccountStatus(user)
    check(await enabled(user),403,'Account pending verification or disabled')
    return issueSession(res,user)
  }
  check(mode==='register',401,'No CaliberConnect account is linked to this Google identity. Register first.')
  check(companyName,400,'Enter your company name to request access.')
  const key=companyName.normalize('NFKC').toLowerCase().replace(/\s+/g,' ')
  let company=await Company.findOne({key})
  if(!company){
    try{company=await Company.create({companyName,key,contactEmail:email})}
    catch(error){if(error.code!==11000)throw error;company=await Company.findOne({key});check(company,409,'Could not find the company registration. Try again.')}
  }
  const name=(payload.name?.trim()||email.split('@')[0]||'Google customer').slice(0,100)
  const password=await bcrypt.hash(randomBytes(48).toString('base64url'),12)
  await User.create({name,email,password,googleSub:payload.sub,role:'CUSTOMER',companyId:company.id,
    isActive:false,approvalStatus:'PENDING',approvalHistory:[{status:'PENDING'}]})
  req.app.locals.live?.directoryChanged?.()
  res.status(201).json({message:'Your registration has been submitted successfully. Your account is awaiting admin approval. You will be able to sign in with Google once your account is approved.'})
}
export async function logout(req,res) {
  await User.updateOne({_id:req.user.id,sessionVersion:req.user.sessionVersion},{$inc:{sessionVersion:1}})
  req.app.locals.live?.revoke(req.user.id)
  res.clearCookie(sessionCookieName,sessionCookieOptions)
  res.json({message:'Signed out'})
}

