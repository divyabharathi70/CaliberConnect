import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { register,login,google,logout,demoLogin } from '../controllers/auth.js'
import { authenticate,authorize,profile,check,restoreProfile } from '../middleware/auth.js'
import {demoAccountsEnabled} from '../config/demo.js'
import {demoAccounts} from '../services/demoAgents.js'
const router = Router()
const limit = rateLimit({windowMs:900000,limit:20,message:{message:'Try again in 15 minutes'}})
router.get('/demo-accounts',async(req,res)=>{
  const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
  check(demoAccountsEnabled()&&(local||process.env.DEMO_ACCOUNTS_ENABLED==='true'),404,'Resource not found')
  res.json({accounts:await demoAccounts()})
})
router.post('/register',limit,register)
router.post('/login',limit,login)
router.post('/demo-login',limit,demoLogin)
router.post('/google',limit,google)
router.post('/logout',authenticate,logout)
const me = (req,res) => res.json(profile(req.user))
router.get('/me',restoreProfile,me)
for (const role of ['CUSTOMER','ADMIN','SUPPORT_AGENT']) {
  router.get('/workspace/'+role,authenticate,authorize(role),me)
}
export default router
