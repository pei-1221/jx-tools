import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import type { PaidModule } from '../../server/user-account/member-catalog'
import { useAccount } from '../account/context'
import {saveGuestTemplate} from './guest-save'
import { runFreeReuse } from './claim-reuse'
import { reuseTemplates } from '../domain/local-project'
import { saveDownload } from '../project-ui/file-downloads'

type FileResult = { bytes: Uint8Array; name: string }
type Props<T> = { module: PaidModule; batch: string; relatedBatch?:(template:T)=>string; sourceBytes?: Uint8Array; disabled: boolean; capture: () => T; prepare: (saved: T) => Promise<FileResult>; children?: ReactNode }
/** 账号侧只收到任务摘要。原始文件、本机模板和生成结果均留在本机。 */
export function ReusePanel<T>({module, disabled, capture, prepare, children}: Props<T>) {
  const { user, space, login,loginToContinue } = useAccount(), location = useLocation()
  const [templates, setTemplates] = useState<Record<string,T>>({}), [name, setName] = useState('')
  const [chosen, setChosen] = useState(''), [message, setMessage] = useState(''), [busy,setBusy] = useState(false)
  const active = useRef(true), lock = useRef(false)
  const selected = chosen && Object.hasOwn(templates,chosen) ? chosen : Object.keys(templates)[0]
  useEffect(() => {
    active.current = true
    if (user) reuseTemplates<T>(space,module).then(data => { if (active.current) setTemplates(data) }).catch(() => { if (active.current) setMessage('无法读取本机模板。') })
    return () => { active.current = false }
  }, [user,space,module])
  /** 一次操作只允许一个提交，失败保留选择供重试。 */
  async function run(operation: () => Promise<void>) {
    if (lock.current) return
    lock.current = true; setBusy(true); setMessage('')
    try { await operation() } catch (error) { if (active.current) setMessage(error instanceof Error ? error.message : '操作失败，请重试。') }
    finally { lock.current = false; if (active.current) setBusy(false) }
  }
  async function download() {
    const file=await runFreeReuse(space,()=>active.current,()=>prepare(templates[selected]))
    saveDownload(new Blob([Uint8Array.from(file.bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),file.name)
    setMessage('已发起文件下载。')
  }
  return <details className="member-reuse" open={location.search === '?reuse=1' || undefined}>
    <summary>{module === 'attendance' ? '跨月复用考勤规则' : '一键复用清洗步骤'}</summary>
    {user ? <fieldset disabled={busy || disabled}><legend>本机模板</legend>
      {children}<label>模板名称 <input value={name} maxLength={60} onChange={e=>setName(e.target.value)} /></label>
      <button type="button" className="secondary" disabled={!name.trim()} onClick={()=>void run(async()=>{
        const key=name.trim()
        if(Object.hasOwn(templates,key)) throw Error('名称已存在，请换一个名称或先删除旧模板。')
        const values=await reuseTemplates(space,module,{name:key,value:capture()})
        setTemplates(values);setChosen(key);setMessage('模板已保存到当前账号的本机工作区。')
      })}>保存当前设置</button>
      {selected && <><label>复用模板 <select value={selected} onChange={e=>{setChosen(e.target.value)}}>{Object.keys(templates).map(key=><option key={key}>{key}</option>)}</select></label>
        <button type="button" className="secondary" onClick={()=>void run(async()=>{setTemplates(await reuseTemplates<T>(space,module,{name:selected}))})}>删除模板</button>
        <button className="secondary" type="button" aria-label="复用并导出" data-jx-free="限免" aria-description="限免" onClick={()=>void run(download)}>复用并导出</button></>}
    </fieldset> : <fieldset disabled={busy||disabled}><label>模板名称 <input value={name} maxLength={60} onChange={e=>setName(e.target.value)}/></label>
      <button type="button" className="secondary" disabled={!name.trim()} onClick={()=>void run(async()=>{
        const key=name.trim(),value=capture()
        const target=await loginToContinue()
        if(!target)return
        const values=await saveGuestTemplate(target,module,key,value)
        setTemplates(values);setChosen(key);setMessage('模板已保存到当前账号的本机工作区。')
      })}>保存当前设置</button> <button type="button" className="secondary" onClick={login}>登录使用</button></fieldset>}
    {message && <p role="status">{message}</p>}
  </details>
}
