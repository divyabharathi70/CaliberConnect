import {useEffect,useState} from 'react'
import {api,errorText,type Account} from '../services/api'

type ProfileData={id:string,name:string,email:string,phone:string,designation:string,role:string,isActive:boolean,createdAt:string,hasProfileImage:boolean,
  approvalStatus?:string,company?:{companyName:string},employeeId?:string,department?:{name:string},assignedTickets?:number,resolvedTickets?:number,availability?:string}
export default function Profile({user}:{user:Account}){
  const [profile,setProfile]=useState<ProfileData>(),[name,setName]=useState(''),[phone,setPhone]=useState(''),[designation,setDesignation]=useState(''),[image,setImage]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
  const [currentPassword,setCurrentPassword]=useState(''),[newPassword,setNewPassword]=useState(''),[passwordBusy,setPasswordBusy]=useState(false),[passwordError,setPasswordError]=useState(''),[passwordNotice,setPasswordNotice]=useState('')
  async function refresh(){
    setError('')
    try{const data=(await api.get<ProfileData>('/profile')).data;setProfile(data);setName(data.name);setPhone(data.phone);setDesignation(data.designation)
      try{const response=await api.get('/profile/avatar',{responseType:'blob'});setImage(URL.createObjectURL(response.data))}catch{setImage('')}
    }catch(e){setError(errorText(e))}
  }
  useEffect(()=>{void refresh();return()=>{if(image)URL.revokeObjectURL(image)}},[user.id])
  async function save(event:React.FormEvent){event.preventDefault();setBusy(true);setError('');setNotice('');try{const data=(await api.patch<ProfileData>('/profile',{name,phone,designation})).data;setProfile(data);setNotice('Profile updated.')}catch(e){setError(errorText(e))}finally{setBusy(false)}}
  async function upload(event:React.ChangeEvent<HTMLInputElement>){const file=event.target.files?.[0];if(!file)return;const body=new FormData();body.append('file',file);setError('');try{await api.put('/profile/avatar',body);await refresh();setNotice('Profile picture updated.')}catch(e){setError(errorText(e))}}
  async function changePassword(event:React.FormEvent){event.preventDefault();setPasswordBusy(true);setPasswordError('');setPasswordNotice('');try{const result=await api.post<{message:string}>('/profile/password',{currentPassword,newPassword});setPasswordNotice(result.data.message);setCurrentPassword('');setNewPassword('')}catch(e){setPasswordError(errorText(e))}finally{setPasswordBusy(false)}}
  const customer=user.role==='CUSTOMER'
  return <div className="mx-auto w-full max-w-[1400px] space-y-5"><div><h2>My Profile</h2><p className="text-slate-600">Manage your personal information and account security.</p></div>
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}{notice&&<p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">{notice}</p>}
    {!profile?<section className="rounded-xl border bg-white p-5">Loading profile…</section>:<>
      <section className="flex flex-wrap items-center gap-5 rounded-xl border bg-white p-5">
        {image?<img src={image} alt="Profile" className="h-20 w-20 rounded-full object-cover"/>:<div className="grid h-20 w-20 place-items-center rounded-full bg-blue-50 text-2xl font-bold text-blue-700">{profile.name.slice(0,2).toUpperCase()}</div>}
        <div className="min-w-48 flex-1"><h3 className="text-lg font-semibold">{profile.name}</h3><p className="text-slate-600">{profile.email}</p><p className="mt-1 text-sm text-slate-500">{customer?'Customer':'Support agent'} · {profile.isActive?'Active':'Inactive'}</p></div>
        <label className="cursor-pointer rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800">Update profile picture<input className="sr-only" type="file" accept="image/png,image/jpeg" onChange={e=>void upload(e)}/></label>
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={save} className="space-y-4 rounded-xl border bg-white p-5"><h3 className="text-lg font-semibold">Personal information</h3>
          <label className="block">Full name<input className="mt-1 w-full" required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
          <label className="block">Email<input className="mt-1 w-full bg-slate-50" readOnly value={profile.email}/></label>
          <label className="block">Phone number<input className="mt-1 w-full" maxLength={40} value={phone} onChange={e=>setPhone(e.target.value)}/></label>
          <label className="block">Designation<input className="mt-1 w-full" maxLength={100} value={designation} onChange={e=>setDesignation(e.target.value)}/></label>
          {customer?<><Read label="Company" value={profile.company?.companyName}/><Read label="Account status" value={profile.approvalStatus??'—'}/><Read label="Registered" value={new Date(profile.createdAt).toLocaleDateString()}/></>:<><Read label="Employee ID" value={profile.employeeId||'Not assigned'}/><Read label="Department" value={profile.department?.name||'Not assigned'}/><Read label="Account status" value={profile.isActive?'Active':'Inactive'}/><Read label="Joined" value={new Date(profile.createdAt).toLocaleDateString()}/></>}
          <button className="primary !w-auto px-4" disabled={busy}>{busy?'Saving…':'Save profile'}</button>
        </form>
        <div className="space-y-5">
          <form onSubmit={changePassword} className="space-y-3 rounded-xl border bg-white p-5"><h3 className="text-lg font-semibold">Change password</h3><label className="block">Current password<input className="mt-1 w-full" type="password" autoComplete="current-password" required value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)}/></label><label className="block">New password<input className="mt-1 w-full" type="password" autoComplete="new-password" minLength={12} maxLength={72} required value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label>{passwordError&&<p role="alert" className="text-sm text-red-700">{passwordError}</p>}{passwordNotice&&<p role="status" className="text-sm text-green-700">{passwordNotice}</p>}<button className="rounded-lg border px-4 py-2 font-semibold" disabled={passwordBusy}>{passwordBusy?'Updating…':'Update password'}</button></form>
        </div>
      </div>
    </>}</div>
}
function Read({label,value}:{label:string,value:unknown}){return <div className="flex justify-between gap-3 text-sm"><span className="text-slate-500">{label}</span><span className="text-right font-medium">{String(value??'—')}</span></div>}
