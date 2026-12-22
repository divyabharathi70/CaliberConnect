import {useEffect,useRef,useState} from 'react'
import {errorText} from '../../services/api'

export function ConfirmAction({title,impact,label='Delete',confirm,close,done}:{
  title:string,impact:string,label?:string,confirm:()=>Promise<unknown>,close:()=>void,done:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const inFlight=useRef(false)
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  useEffect(()=>{dialog.current?.showModal()},[])
  async function submit(){
    if(inFlight.current)return
    inFlight.current=true
    wait(true)
    fail('')
    try{
      await confirm()
      done()
    }catch(e){
      fail(errorText(e))
      inFlight.current=false
      wait(false)
    }
  }
  return <dialog ref={dialog} className="m-auto w-11/12 max-w-md rounded-xl border bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/50"
    aria-label={title} onCancel={event=>{event.preventDefault();if(!inFlight.current)close()}}>
    <h3 className="text-lg font-semibold">{title}</h3>
    <p className="mt-2">{impact}</p>
    {error&&<small role="alert" className="mt-3">{error}</small>}
    <div className="mt-5 flex flex-wrap justify-end gap-3">
      <button type="button" className="rounded-lg border px-4 py-2" disabled={busy} onClick={close}>Cancel</button>
      <button type="button" className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-800"
        disabled={busy} onClick={()=>void submit()}>{busy?'Working…':label}</button>
    </div>
  </dialog>
}
