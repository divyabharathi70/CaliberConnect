export function Pages({page,total,go,size=10}:{page:number,total:number,go:(n:number)=>void,size?:number}){
  return <div className="flex items-center gap-4 py-4 text-sm">
    <span className="mr-auto text-slate-500">{total} results</span>
    <button type="button" disabled={page<=1} onClick={()=>go(page-1)}>Previous</button>
    {page} / {Math.max(1,Math.ceil(total/size))}
    <button type="button" disabled={page*size>=total} onClick={()=>go(page+1)}>Next</button>
  </div>
}
export function Loading({error,reload}:{error:string,reload:()=>void}){
  return error?<div role="alert" className="text-red-700 p-5">{error} <button type="button" onClick={reload} className="underline">Retry</button></div>:<div className="h-40 animate-pulse rounded-xl bg-slate-100" aria-label="Loading"/>
}

