import { useEffect, useRef, useState } from 'react'
import { api, context, initializeOperations, moduleNames, openFeedback, recordStage } from './client'
import './operations.css'
export function PublicOperations() {
  const [available,setAvailable] = useState(false)
  const [open,setOpen] = useState(false)
  const [description,setDescription] = useState('')
  const [contact,setContact] = useState('')
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState(false)
  const [info,setInfo] = useState(context())
  const id = useRef(crypto.randomUUID())
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    void initializeOperations().then(setAvailable)
    const feedback = (event:Event) => {
      const detail = (event as CustomEvent<ReturnType<typeof context>>).detail
      setInfo(detail ?? context()); setMessage(''); setOpen(true)
    }
    const exported = () => setNotice(true)
    const visit = () => { if (location.hash === '#/attendance') recordStage('visit') }
    window.addEventListener('hashchange',visit)
    window.addEventListener('jx-feedback',feedback); window.addEventListener('jx-exported',exported)
    return ()=>{window.removeEventListener('hashchange',visit);window.removeEventListener('jx-feedback',feedback);window.removeEventListener('jx-exported',exported)}
  },[])
  useEffect(()=>{ if (open) dialog.current?.showModal(); else dialog.current?.close() },[open])
  async function submit() {
    if (busy) return
    setBusy(true);setMessage('')
    try { await api('public/feedback',{id:id.current,...info,description,contact}); setMessage('已收到反馈，谢谢。');setDescription('');setContact('');id.current=crypto.randomUUID() }
    catch(e) {setMessage(e instanceof Error ? e.message:'提交失败，内容已保留，请重试')}
    finally {setBusy(false)}
  }
  return <>
    {notice && <div className="jx-export-feedback" role="status"><span>文件已生成，已发起下载。</span><button className="secondary" onClick={()=>{setNotice(false)}}>顺利完成</button><button className="secondary" onClick={()=>openFeedback()}>遇到困难</button><button className="secondary" aria-label="关闭导出提示" onClick={()=>setNotice(false)}>×</button></div>}
    <dialog className="jx-feedback-dialog" ref={dialog} onCancel={()=>setOpen(false)}>
      <header><h2>问题反馈</h2><button className="secondary" aria-label="关闭问题反馈" onClick={()=>setOpen(false)}>×</button></header>
      <p>{moduleNames[info.module] ?? 'JX TOOLS'} · {({visit:'使用页面',import:'导入文件',rules:'确认规则',review:'核对与补充',export:'导出报表'} as Record<string,string>)[info.stage]}</p>
      <label>问题描述<textarea autoFocus disabled={busy} maxLength={2000} value={description} onChange={e=>{setDescription(e.target.value);id.current=crypto.randomUUID()}} placeholder="在哪一步遇到什么问题？请勿填写员工姓名或表格内容。" /></label>
      <label>联系方式（选填）<input disabled={busy} maxLength={120} value={contact} onChange={e=>{setContact(e.target.value);id.current=crypto.randomUUID()}} /></label>
      <small>仅提交您填写的内容、模块、步骤和版本；不上传原始表格。</small>
      {!available && <p role="status">反馈服务尚未连接，暂时无法在线提交。 <button className="secondary" onClick={()=>void initializeOperations().then(setAvailable)}>重试连接</button></p>}
      {message && <p role="status">{message}</p>}
      <footer><button className="secondary" onClick={()=>setOpen(false)}>关闭</button><button disabled={!available || busy || description.trim().length<2} onClick={()=>void submit()}>{busy?'提交中…':'提交反馈'}</button></footer>
    </dialog>
  </>
}
