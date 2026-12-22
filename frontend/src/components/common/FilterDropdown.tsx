import {useEffect,useId,useRef,useState,type KeyboardEvent as ReactKeyboardEvent} from 'react'
import {createPortal} from 'react-dom'
import {Check,ChevronDown} from 'lucide-react'

export type FilterOption={value:string,label:string}
type Props={label:string,value:string,options:FilterOption[],onChange:(value:string)=>void,className?:string,fill?:boolean,disabled?:boolean}

export function filterOptions(labels:string[],values=labels):FilterOption[]{
  return labels.map((label,index)=>({label,value:values[index]??label}))
}

export default function FilterDropdown({label,value,options,onChange,className='',fill=false,disabled=false}:Props){
  const id=useId(),root=useRef<HTMLSpanElement>(null),panel=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null)
  const [open,setOpen]=useState(false),[closing,setClosing]=useState(false),[active,setActive]=useState(0),[position,setPosition]=useState({left:0,top:0,width:0,maxHeight:280})
  const closeTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  useEffect(()=>()=>{if(closeTimer.current)clearTimeout(closeTimer.current)},[])
  function close(restoreFocus=false){
    if(!open)return
    setClosing(true);closeTimer.current=setTimeout(()=>{setOpen(false);setClosing(false)},120)
    if(restoreFocus)trigger.current?.focus()
  }
  const selected=options.find(option=>option.value===value)??options[0]
  useEffect(()=>{
    if(!open)return
    const outside=(event:PointerEvent)=>{const target=event.target as Node;if(!root.current?.contains(target)&&!panel.current?.contains(target))close()}
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();close(true)}}
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape)
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)}
  },[open])
  function show(){
    if(disabled)return
    const rect=trigger.current?.getBoundingClientRect();if(!rect)return
    const availableBelow=window.innerHeight-rect.bottom-8,availableAbove=rect.top-8
    const maxHeight=Math.max(100,Math.min(280,Math.max(availableBelow,availableAbove)))
    setPosition({left:rect.left,top:availableBelow>=Math.min(280,options.length*40)?rect.bottom+4:Math.max(8,rect.top-maxHeight-4),width:rect.width,maxHeight})
    if(closeTimer.current)clearTimeout(closeTimer.current)
    setClosing(false);setActive(Math.max(0,options.findIndex(option=>option.value===value)));setOpen(true)
  }
  function choose(option:FilterOption){onChange(option.value);close(true)}
  function keyDown(event:ReactKeyboardEvent<HTMLButtonElement>){
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault()
      if(!open){show();return}
      setActive(index=>(index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length)
    }else if(event.key==='Home'&&open){event.preventDefault();setActive(0)}
    else if(event.key==='End'&&open){event.preventDefault();setActive(options.length-1)}
    else if((event.key==='Enter'||event.key===' ')&&open){event.preventDefault();if(options[active])choose(options[active])}
  }
  return <span ref={root} className={`filter-dropdown ${fill?'filter-dropdown-fill':'filter-dropdown-auto'} ${className}`}>
    <select aria-hidden="true" tabIndex={-1} className="filter-dropdown-sizer" value={value} disabled>
      {options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
    <button ref={trigger} type="button" className="filter-dropdown-trigger" aria-label={`${label}: ${selected?.label??label}`} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open?id:undefined} aria-activedescendant={open?`${id}-option-${active}`:undefined} disabled={disabled} onClick={()=>open?close():show()} onKeyDown={keyDown}>
      <span className="filter-dropdown-value">{selected?.label??label}</span><ChevronDown size={16} aria-hidden="true" className={`filter-dropdown-chevron ${open&&!closing?'is-open':''}`}/>
    </button>
    {open&&createPortal(<div ref={panel} id={id} role="listbox" aria-label={label} className={`filter-dropdown-panel ${closing?'is-closing':''}`} style={{left:position.left,top:position.top,width:position.width,maxHeight:position.maxHeight}}>
      {options.map((option,index)=><div id={`${id}-option-${index}`} key={option.value} role="option" aria-selected={option.value===value}
        className={`filter-dropdown-option ${index===active?'is-active':''}`} onMouseEnter={()=>setActive(index)} onClick={()=>choose(option)}>
        <span>{option.label}</span>{option.value===value&&<Check size={16} aria-hidden="true"/>}
      </div>)}
    </div>,document.body)}
  </span>
}
