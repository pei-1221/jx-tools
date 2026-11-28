import * as React from 'react'
import {keptProjects,type ProjectSpace} from '../domain/local-project'

/** 只在恢复窗口且确有保留项目时显示。 */
export function KeptProjects({space,pick}:{space:ProjectSpace;pick:(id:string,name:string)=>Promise<void>}) {
  const [items,setItems]=React.useState<{id:string;name:string}[]>([])
  const [message,setMessage]=React.useState(''),[busy,setBusy]=React.useState(false)
  const lock=React.useRef(false)
  React.useEffect(()=>{
    let live=true
    keptProjects(space).then(items=>{if(live)setItems(items)}).catch(()=>{if(live)setMessage('无法读取本机项目。')})
    return ()=>{live=false}
  },[space])
  async function open(id:string,name:string) {
    if(lock.current)return
    lock.current=true;setBusy(true)
    try{await pick(id,name)}catch(err){setMessage(err instanceof Error?err.message:'无法恢复项目。')}
    finally{lock.current=false;setBusy(false)}
  }
  return <>{items.length>0&&<div><strong>本账号保留的项目</strong>{items.map(item=><button key={item.id} type="button" className="secondary" disabled={busy} onClick={()=>void open(item.id,item.name)}>{item.name}</button>)}</div>}{message&&<p role="alert">{message}</p>}</>
}
