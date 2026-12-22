import {useEffect,useRef,useState} from 'react'
import {Link,useNavigate} from 'react-router-dom'
import {useForm} from 'react-hook-form'
import {zodResolver} from '@hookform/resolvers/zod'
import {z} from 'zod'
import {GoogleLogin} from '@react-oauth/google'
import {ArrowRight,Eye,EyeOff,LoaderCircle} from 'lucide-react'
import {api,errorText,type Account} from '../../services/api'
import {preloadResource} from '../../hooks/useResource'

const credentials=z.object({
  email:z.string().trim().email('Enter a valid work email').max(254),
  password:z.string().min(1,'Enter a password').refine(s=>new TextEncoder().encode(s).length<=72,'Maximum 72 bytes')
})
const details=z.object({
  name:z.string().trim().min(2).max(100),
  companyName:z.string().trim().min(2).max(150),
  companyEmail:z.union([z.literal(''),z.string().trim().email('Enter a valid company email').max(254)]),
  confirmPassword:z.string()
})
const registration=credentials.extend(details.shape).refine(v=>v.password===v.confirmPassword,{path:['confirmPassword'],message:'Passwords must match'})
const signIn=credentials.extend(details.partial().shape)
type Values=z.infer<typeof signIn>
type Props={registerMode:boolean,enter:(user:Account)=>Promise<void>,notify:(s:string)=>void}
export default function AuthForm({registerMode:newCompany,enter,notify}:Props){
  const navigate=useNavigate()
  const googleWrap=useRef<HTMLDivElement>(null)
  const [show,setShow]=useState(false)
  const [error,setError]=useState('')
  const [demos,setDemos]=useState<{label:string,email:string}[]>([])
  const [demoBusy,setDemoBusy]=useState(false)
  const [googleScale,setGoogleScale]=useState(1)
  const {register,getValues,handleSubmit,formState:{errors,isSubmitting}}=useForm<Values>({
    resolver:zodResolver(newCompany?registration:signIn)
  })
  useEffect(()=>{
    const parent=googleWrap.current?.parentElement
    if(!parent)return
    const resize=()=>setGoogleScale(Math.min(parent.clientWidth/400,1.1))
    resize()
    const observer=new ResizeObserver(resize)
    observer.observe(parent)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    if(newCompany)return
    void import('../admin/Directory')
    void import('../Overview')
    const controller=new AbortController()
    api.get('/auth/demo-accounts',{signal:controller.signal})
      .then(({data})=>{if(!controller.signal.aborted)setDemos(data.accounts)})
      .catch(()=>{if(import.meta.env.DEV&&!controller.signal.aborted)setDemos([
        {label:'Admin',email:'admin@caliberconnect.test'},
        {label:'Customer',email:'customer@caliberconnect.test'}
      ])})
    return ()=>controller.abort()
  },[newCompany])
  async function submit(values:Values){
    setError('');notify('')
    try{
      const [response]=await Promise.all([
        api.post(newCompany?'/auth/register':'/auth/login',values),
        newCompany?Promise.resolve():import('../admin/Directory')
      ])
      const {data}=response
      if(newCompany){notify(data.message);navigate('/login')}
      else{void preloadResource('/overview').catch(()=>{});await enter(data.user)}
    }catch(e){
      const fields=(e as {response?:{data?:{fields?:Record<string,string[]>}}}).response?.data?.fields
      const labels:Record<string,string>={name:'Full name',email:'Work email',password:'Password',companyName:'Company name',
        companyEmail:'Company email',phone:'Contact number',confirmPassword:'Confirm password'}
      const details=Object.entries(fields??{}).flatMap(([key,messages])=>(messages??[]).map(message=>(labels[key]??key)+': '+message))
      setError(details.length?details.join(' '):errorText(e))
    }
  }
  async function enterDemo(email:string){
    setDemoBusy(true);setError('');notify('')
    try{
      const {data}=await api.post('/auth/demo-login',{email})
      void preloadResource('/overview').catch(()=>{})
      await enter(data.user)
    }catch(e){setError(errorText(e))}
    finally{setDemoBusy(false)}
  }
  async function googleSuccess(response:{credential?:string}){
    setError('');notify('')
    if(!response.credential){setError('Google did not return an identity token. Try again.');return}
    const companyName=getValues('companyName')?.trim()
    if(newCompany&&(!companyName||companyName.length<2)){
      setError('Enter your company name before requesting access with Google.')
      return
    }
    try{
      const {data}=await api.post('/auth/google',{credential:response.credential,mode:newCompany?'register':'login',...(newCompany?{companyName}:{})})
      if(data.user)await enter(data.user)
      else{notify(data.message);navigate('/login')}
    }catch(e){setError(errorText(e))}
  }
  function field(key:keyof Values,label:string,hint:string,type='text',auto='off'){
    return <div><label htmlFor={key}>{label}</label><div className="relative">
      <input id={key} {...register(key)} type={type==='password'&&show?'text':type} placeholder={hint} autoComplete={auto}/>
      {key==='password'&&<button type="button" className="absolute right-0 p-3 text-slate-500" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}>{show?<EyeOff size={19}/>:<Eye size={19}/>}</button>}
    </div>{errors[key]&&<small>{errors[key]?.message}</small>}</div>
  }
  return <><h2>{newCompany?'Register your company':'Sign in'}</h2>
    <p>{newCompany?'For new customer companies. Access requires verification.':'Use your work account to access Caliber InterConnect.'}</p>
    <form className="my-6 space-y-4" noValidate onSubmit={handleSubmit(submit)}>
      {newCompany&&field('name','Full name','Your full name','text','name')}
      {field('email','Work email','name@company.com','email','username')}
      {newCompany&&field('companyName','Company name','Registered company name','text','organization')}
      {newCompany&&field('companyEmail','Company email (optional)','support@company.com','email','email')}
      {field('password','Password',newCompany?'Create a password':'Enter your password','password',newCompany?'new-password':'current-password')}
      {newCompany?field('confirmPassword','Confirm password','Repeat your password','password','new-password'):<Link className="block text-right" to="/help">Forgot password?</Link>}
      {error&&<small role="alert">{error}</small>}
      <button className="primary" disabled={isSubmitting}>{isSubmitting?<LoaderCircle className="animate-spin"/>:<>{newCompany?'Request access':'Sign in'}<ArrowRight size={18}/></>}</button>
    </form>
    {import.meta.env.VITE_GOOGLE_CLIENT_ID&&<div className="my-5 space-y-3">
      <div className="flex items-center gap-3 text-xs text-slate-500"><span className="h-px flex-1 bg-slate-200"/><span>OR</span><span className="h-px flex-1 bg-slate-200"/></div>
      <div ref={googleWrap} className="auth-google-button flex justify-center" style={{transform:`scaleX(${googleScale})`}}><GoogleLogin text={newCompany?'signup_with':'signin_with'} shape="rectangular" theme="outline" size="large" width={400}
        onSuccess={googleSuccess} onError={()=>setError('Google sign in failed. Please try again.')}/></div>
    </div>}
    <p className="text-center">{newCompany?'Already registered?':'New customer?'} <Link onClick={()=>notify('')} to={newCompany?'/login':'/register'}>{newCompany?'Sign in':'Register your company'}</Link></p>
    {!newCompany&&demos.length>0&&<div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <h3 className="mb-2 font-semibold">Demo accounts</h3>
      <div className="grid grid-cols-2 gap-2">
        {demos.map(({label,email})=><button key={email} type="button" disabled={isSubmitting||demoBusy}
          className="min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-sm font-semibold text-blue-800 hover:border-blue-300 hover:bg-blue-50"
          onClick={()=>void enterDemo(email)}>
          {label}
        </button>)}
      </div>
    </div>}
  </>
}


