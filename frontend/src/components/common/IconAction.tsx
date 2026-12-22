import {createPortal} from 'react-dom'
import {useState} from 'react'
import type {LucideIcon} from 'lucide-react'

type Tone='blue'|'neutral'|'amber'|'red'|'green'
export function IconAction({label,icon:Icon,onClick,tone='blue',disabled=false}:{
  label:string,icon:LucideIcon,onClick:()=>void,tone?:Tone,disabled?:boolean
}){
  const [position,setPosition]=useState<{left:number,top:number}|null>(null)
  function show(button:HTMLButtonElement){const rect=button.getBoundingClientRect();setPosition({left:rect.left+rect.width/2,top:rect.top-7})}
  const colors:Record<Tone,string>={blue:'border-blue-200 text-blue-700 hover:bg-blue-50',neutral:'border-slate-200 text-slate-700 hover:bg-slate-50',
    amber:'border-amber-200 text-amber-700 hover:bg-amber-50',red:'border-red-200 text-red-700 hover:bg-red-50',green:'border-green-200 text-green-700 hover:bg-green-50'}
  return <>
    <button type="button" aria-label={label} title={label} disabled={disabled} className={'app-icon-action '+colors[tone]} onClick={onClick}
      onMouseEnter={event=>show(event.currentTarget)} onMouseLeave={()=>setPosition(null)}
      onFocus={event=>show(event.currentTarget)} onBlur={()=>setPosition(null)}>
      <Icon size={17} strokeWidth={1.9}/>
    </button>
    {position&&createPortal(<span role="tooltip" aria-hidden="true" className="app-icon-tooltip" style={{left:position.left,top:position.top}}>{label}</span>,document.body)}
  </>
}
