import {env} from './env.js'

export function demoAccountsEnabled(){
  if(process.env.DEMO_ACCOUNTS_ENABLED==='true')return true
  if(process.env.NODE_ENV==='production')return false
  if(!['localhost','127.0.0.1','[::1]'].includes(new URL(env.CLIENT_ORIGIN).hostname))return false
  if(env.MONGODB_URI==='mongodb://127.0.0.1:27017/caliberconnect')return true
  const uri=env.MONGODB_URI.split('?')[0]
  const database=uri.slice(uri.lastIndexOf('/')+1)
  return Boolean(process.env.DEMO_ACCOUNTS_DATABASE&&database===process.env.DEMO_ACCOUNTS_DATABASE)
}
