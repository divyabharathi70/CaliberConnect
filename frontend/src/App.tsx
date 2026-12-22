import {live,useLive} from './services/live'
import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {Routes,Route,Navigate,Link,useLocation,useNavigate} from 'react-router-dom'
import {ArrowLeft,CircuitBoard,ClipboardList,UsersRound,RefreshCw} from 'lucide-react'
import {api,errorText,type Account} from './services/api'
import AuthForm from './pages/auth/AuthForm'
import {preloadResource} from './hooks/useResource'

const Directory=lazy(()=>import('./pages/admin/Directory'))

export default function App(){
  const [user,setUser]=useState<Account>()
  const [notice,setNotice]=useState('')
  const [authLoading,setAuthLoading]=useState(true)
  const [restoreError,setRestoreError]=useState('')
  const [authRetry,retryAuth]=useState(0)
  const loginStarted=useRef(false)
  const navigate=useNavigate()
  const location=useLocation()
  const protectedRoute=location.pathname.startsWith('/workspace')||/^\/(?:admin|agent|customer)\//.test(location.pathname)
  function expired(){
    live.disconnect()
    setUser(undefined)
    setAuthLoading(false)
    setNotice('Session ended. Please sign in again.')
    navigate('/login',{replace:true})
  }
  useLive<string>('disconnect',reason=>{if(reason==='io server disconnect')expired()})
  useLive<Error>('connect_error',error=>{if(error.message==='Sign in again')expired()})
  useEffect(()=>{
    let active=true
    const interceptor=api.interceptors.response.use(response=>response,error=>{
      const url=error.config?.url??''
      if(error.response?.status===401&&!/\/auth\/(?:login|register|me|demo-accounts)(?:$|\?)/.test(url))
        window.dispatchEvent(new Event('caliberconnect:session-expired'))
      return Promise.reject(error)
    })
    const onExpired=()=>expired()
    window.addEventListener('caliberconnect:session-expired',onExpired)
    if(location.pathname==='/workspace/overview')void preloadResource('/overview').catch(()=>{})
    const sessionRequest=api.get<Account>('/auth/me')
    const workspaceRequest=location.pathname.startsWith('/workspace')?import('./pages/admin/Directory'):Promise.resolve()
    Promise.all([sessionRequest,workspaceRequest]).then(([{data}])=>{
      if(!active||loginStarted.current)return
      setRestoreError('')
      setUser(data)
      live.connect()
      if(['/','/login','/register','/help'].includes(location.pathname))navigate('/workspace/overview',{replace:true})
    }).catch(error=>{
      if(!active||loginStarted.current)return
      if(error.response?.status===401){setUser(undefined);live.disconnect()}
      else if(protectedRoute)setRestoreError(errorText(error))
    }).finally(()=>{if(active)setAuthLoading(false)})
    return ()=>{
      active=false
      api.interceptors.response.eject(interceptor)
      window.removeEventListener('caliberconnect:session-expired',onExpired)
    }
  },[authRetry])
  async function enter(account:Account){
    loginStarted.current=true
    setUser(account)
    live.connect()
    setNotice('')
    navigate('/workspace/overview',{replace:true})
  }
  async function leave(){
    live.disconnect()
    try{await api.post('/auth/logout');setNotice('Signed out successfully.')}
    catch(e){setNotice(errorText(e)+' Local session cleared.')}
    setUser(undefined)
    navigate('/login',{replace:true})
  }
  const home=user?'/workspace/overview':'/login'
  if(authLoading&&protectedRoute)return <div className="grid min-h-screen place-items-center bg-slate-50 text-slate-600">Checking your session…</div>
  if(restoreError&&protectedRoute)return <div className="grid min-h-screen place-items-center bg-slate-50 p-6 text-slate-700"><div className="max-w-md rounded-xl border bg-white p-6 text-center shadow-sm"><h1 className="text-lg font-semibold">Unable to verify your session</h1><p className="my-3 text-slate-600">{restoreError}</p><button className="primary" onClick={()=>{setAuthLoading(true);retryAuth(value=>value+1)}}>Try again</button></div></div>
  if(user) return <Suspense fallback={<div className="grid min-h-screen place-items-center bg-slate-50 text-slate-600">Loading workspace…</div>}><Routes><Route path='/workspace/:resource?/:ticketId?' element={<Directory user={user} leave={leave}/>}/>
    <Route path='/customer/feedback' element={<Navigate to={user.role==='CUSTOMER'?'/workspace/feedback':'/workspace/overview'} replace/>}/>
    <Route path='/customer/profile' element={<Navigate to={user.role==='CUSTOMER'?'/workspace/profile':'/workspace/overview'} replace/>}/>
    <Route path='/agent/profile' element={<Navigate to={user.role==='SUPPORT_AGENT'?'/workspace/profile':'/workspace/overview'} replace/>}/>
    <Route path='/admin/feedback' element={<Navigate to={user.role==='ADMIN'?'/workspace/feedback':'/workspace/overview'} replace/>}/>
    <Route path='*' element={<Navigate to='/workspace/overview' replace/>}/></Routes></Suspense>
  const capabilities=[[CircuitBoard,'PCB Design & Validation Support'],[ClipboardList,'Technical Issue Tracking'],[UsersRound,'Engineering Team Collaboration'],[RefreshCw,'Real-Time Resolution Updates']] as const
  return <main className="auth-layout">
    <aside className="auth-brand-panel">
      <div className="auth-brand"><img src="/caliberconnect-mark.svg" alt=""/><span>Caliber InterConnect</span></div>
      <div className="auth-copy"><span className="auth-kicker">ENGINEERING SERVICES</span>
        <h1>Engineering support,<br/>connected.</h1>
        <h2>One platform. Every project.<br/>Better support.</h2>
        <p>Manage engineering projects, report technical issues, collaborate with support teams and track resolutions through one connected support platform.</p>
        <div className="auth-capabilities">{capabilities.map(([Icon,label])=><div className="auth-capability" key={label}><Icon size={19}/><span>{label}</span></div>)}</div>
      </div>
    </aside>
    <section className="auth-main"><div className="auth-card auth-form">
      {notice && <p role="status" className="mb-5 rounded-lg bg-blue-50 p-4 text-blue-900">{notice}</p>}
      <Routes>
        {['login','register'].map(path=><Route key={path} path={'/'+path} element={user?<Navigate to={home} replace/>:
          <AuthForm key={path} registerMode={path==='register'} enter={enter} notify={setNotice}/>}/>)}
        <Route path="/help" element={<><h2>Password assistance</h2><p>Contact your company’s support administrator to verify your identity and request an account reset. Never share your password.</p><Link className="mt-6 flex gap-2" to="/login"><ArrowLeft size={18}/>Back to sign in</Link></>}/>
        <Route path="*" element={<Navigate to={home} replace/>}/>
      </Routes>
    </div></section>
  </main>
}



