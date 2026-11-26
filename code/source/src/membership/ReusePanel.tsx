import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { PaidModule, Source } from '../../server/user-account/member-catalog'
import { useAccount } from '../account/context'
import { request } from '../account/client'
import { currentSpace, reuseTemplates, sameSpace } from '../domain/local-project'
import { saveDownload } from '../project-ui/file-downloads'

type FileResult = { bytes: Uint8Array; name: string }
type Receipt = { settled: boolean; source: Source }
type Props<T> = { module: PaidModule; batch: string; relatedBatch?:(template:T)=>string; sourceBytes?: Uint8Array; disabled: boolean; capture: () => T; prepare: (saved: T) => Promise<FileResult>; children?: ReactNode }
/** 账号侧只收到任务摘要。原始文件、本机模板和生成结果均留在本机。 */
export function ReusePanel<T>({module, batch, relatedBatch, sourceBytes, disabled, capture, prepare, children}: Props<T>) {
  const { user, space, login } = useAccount(), location = useLocation()
  const [templates, setTemplates] = useState<Record<string,T>>({}), [name, setName] = useState('')
  const [chosen, setChosen] = useState(''), [message, setMessage] = useState(''), [busy,setBusy] = useState(false)
  const [receipt, setReceipt] = useState<Receipt>(), [confirm, setConfirm] = useState(false)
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
  /** 键由不可变来源、模块和当前批次组成，不含文件名、表头或业务行。 */
  async function context() {
    if (!user || !active.current || !sameSpace(space,await currentSpace())) throw Error('请在当前账号中重新打开任务。')
    if (!sourceBytes?.byteLength) throw Error('未找到原始文件，请重新导入后领取。')
    const fingerprint = await crypto.subtle.digest('SHA-256',Uint8Array.from(sourceBytes))
    const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([user.id,module,batch,relatedBatch?.(templates[selected]) ?? '',...new Uint8Array(fingerprint)])))
    return { module, owner:user.id, task:Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,'0')).join('') }
  }
  /** 开始时预占，文件生成后才取得回执；服务端重复收到领取也只结算一次。 */
  async function download() {
    const task = await context()
    const start = await request<Receipt>('member-start',task)
    const pulse = window.setInterval(()=>{ void request('member-renew',task).catch(()=>undefined) },30_000)
    try {
      const file = await prepare(templates[selected])
      const blob = new Blob([Uint8Array.from(file.bytes)], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
      if (!active.current || !sameSpace(space,await currentSpace())) throw Error('账号或当前工作表已切换。')
      const result = await request<Receipt>('member-claim',task)
      if (!active.current || !sameSpace(space,await currentSpace())) throw Error('账号或当前工作表已切换。')
      saveDownload(blob,file.name)
      setReceipt(result); setConfirm(false)
      setMessage(start.settled ? '已重新导出，未重复扣次。' : result.source === 'member' ? '已领取，使用会员权益。' : '已领取，使用 1 次'+(result.source === 'trial'?'免费试用。':'次包。'))
    } catch(error) {
      await request('member-cancel',task).catch(() => undefined)
      throw error
    } finally { window.clearInterval(pulse) }
  }
  return <details className="member-reuse" open={location.search === '?reuse=1' || undefined}>
    <summary>{module === 'attendance' ? '跨月复用考勤规则' : '一键复用清洗步骤'}</summary>
    {user ? <fieldset disabled={busy || disabled}><legend>本机模板</legend>
      {children}<label>模板名称 <input value={name} maxLength={60} onChange={e=>setName(e.target.value)} /></label>
      <button type="button" className="secondary" disabled={!name.trim()} onClick={()=>void run(async()=>{
        const key=name.trim()
        if(Object.hasOwn(templates,key)) throw Error('名称已存在，请换一个名称或先删除旧模板。')
        const values=await reuseTemplates(space,module,{name:key,value:capture()})
        setTemplates(values);setChosen(key);setConfirm(false);setMessage('模板已保存到当前账号的本机工作区。')
      })}>保存当前设置</button>
      {selected && <><label>复用模板 <select value={selected} onChange={e=>{setChosen(e.target.value);setConfirm(false)}}>{Object.keys(templates).map(key=><option key={key}>{key}</option>)}</select></label>
        <button type="button" className="secondary" onClick={()=>void run(async()=>{setTemplates(await reuseTemplates<T>(space,module,{name:selected}));setConfirm(false)})}>删除模板</button>
        <button type="button" onClick={()=>setConfirm(true)}>复用并导出</button></>}
      {confirm && selected && <div className="member-reuse-confirm"><span>{receipt ? '原任务再次领取免费。' : '本批新数据领取时优先用会员，其次用本模块试用或次包 1 次。原任务再次领取免费。'}</span>
        <button type="button" onClick={()=>void run(download)}>领取 XLSX</button><button type="button" className="secondary" onClick={()=>setConfirm(false)}>取消</button></div>}
    </fieldset> : <button type="button" className="secondary" onClick={login}>登录使用</button>}
    {message && <p role="status">{message} <Link to="/services">查看权益</Link></p>}
  </details>
}
