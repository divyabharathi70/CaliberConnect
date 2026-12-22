import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { User, Company } from '../models/accounts.js'

export function check(condition, status, message) {
  if (!condition) throw Object.assign(new Error(message), { status })
}
export const profile = ({id,name,email,role,companyId}) => ({id,name,email,role,companyId})
export const enabled = async user => user?.isActive && (user.role !== 'CUSTOMER' || (user.approvalStatus==='APPROVED' &&
  !!await Company.exists({_id:user.companyId, isActive:true})))

const claims = { issuer:'caliberconnect', audience:'portal' }
export const sessionCookieName='caliberconnect_session'
const production=process.env.NODE_ENV==='production'
export const sessionCookieOptions={httpOnly:true,secure:production,sameSite:production?'none':'lax',path:'/'}
export const issue = user => jwt.sign({ sub:user.id, role:user.role, companyId:user.companyId?.toString(), version:user.sessionVersion },
  env.JWT_SECRET, {...claims, algorithm:'HS256', expiresIn:env.JWT_EXPIRES_IN })

export function cookieToken(header='') {
  const pair=header.split(';').map(value=>value.trim()).find(value=>value.startsWith(sessionCookieName+'='))
  if(!pair)return undefined
  try{return decodeURIComponent(pair.slice(sessionCookieName.length+1))}catch{return undefined}
}

export async function readSession(token) {
  let payload
  try {
    payload = jwt.verify(token, env.JWT_SECRET, {...claims, algorithms:['HS256']})
  } catch { check(false,401,'Sign in again') }
  check(/^[a-f0-9]{24}$/.test(payload.sub) && payload.exp,401,'Invalid session')
  const [user,activeCompany] = await Promise.all([
    User.findById(payload.sub),
    payload.companyId?Company.exists({_id:payload.companyId,isActive:true}):Promise.resolve(undefined)
  ])
  check(user&&user.sessionVersion===payload.version&&user.role===payload.role,401,'Session ended')
  const accountEnabled=user.role==='CUSTOMER'
    ?(payload.companyId&&String(user.companyId)===payload.companyId&&user.isActive&&user.approvalStatus==='APPROVED'&&activeCompany)
    :user.isActive
  check(payload.companyId?accountEnabled:await enabled(user),401,'Session ended')
  return {user,payload}
}
export async function authenticate(req,res,next) {
  try {
    const token = cookieToken(req.get('cookie')) || /^Bearer ([^ ]+)$/.exec(req.get('authorization'))?.[1]
    req.user = (await readSession(token)).user
    next()
  } catch(error) {
    if(error.status===401)res.clearCookie(sessionCookieName,sessionCookieOptions)
    next(error)
  }
}
export const authorize = role => (req,res,next) => {
  check(req.user.role === role,403,'Access denied')
  next()
}

