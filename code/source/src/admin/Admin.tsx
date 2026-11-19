import { Maintenance } from './Maintenance'
import { AccountSecurity, AccountLink } from './AccountSecurity'
import { OverviewPanel } from './OverviewPanel'
import { AccountForm } from './AccountForm'
import { useCallback, useEffect, useState, useRef } from 'react'
import { api, moduleNames } from '../operations/client'
import './admin.css'
type Account = {id:string;name:string;role:'owner'|'operator'|'viewer';modules:string[];disabled:boolean}
type Auth = {account:Account;csrf:string}
type Row = Record<string,string|number|boolean|string[]>
export type Suggestion = {id:string;title:string;evidence:string;certainty:string;action:string;metric:string;status:string;revision?:number}
export type Overview = {devices:number;newDevices:number;returningDevices:number;operations:number;success:number;failures:number;cancelled:number;exports:number;flowStarts:number;flowCompleted:number;insufficient:boolean;versions:string[];suggestions:Suggestion[];stages:{stage:string;count:number}[];modules:{id:string;integrated:boolean;enabled:boolean;devices:number;exports:number;failures:number;operations:number;success:number;cancelled:number}[]}
const pages = [{id:'overview',label:'数据概览'},{id:'feedback',label:'问题反馈'},{id:'errors',label:'错误记录'},{id:'modules',label:'统计设置'},{id:'accounts',label:'账号与权限'},{id:'audit',label:'操作日志'},{id:'maintenance',label:'运行维护'}]
const statusOptions = ['待处理','处理中','待验证','已完成']
const stages:Record<string,string> = {import:'导入考勤',rules:'确认规则',review:'核对与补充',export:'导出报表',visit:'进入工具'}
const roles:Record<string,string> = {owner:'主管理员',operator:'运营客服',viewer:'只读'}
const shanghaiDay = () => new Date(Date.now()+8*3600000).toISOString().slice(0,10)
export function Admin() {
  const detailDialog = useRef<HTMLDialogElement>(null)
  const generation = useRef(0)
  const [auth,setAuth] = useState<Auth>()
  const [checking,setChecking] = useState(true)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [page,setPage] = useState('overview')
  const [module,setModule] = useState('all')
  const [from,setFrom] = useState(shanghaiDay().slice(0,8)+'01')
  const [to,setTo] = useState(shanghaiDay())
  const [overview,setOverview] = useState<Overview>()
  const [loadedRows,setLoadedRows] = useState<{page:string;rows:Row[]}>({page:'',rows:[]})
  // Effects run after render: never render a previous page's differently shaped rows.
  const rows = loadedRows.page === page ? loadedRows.rows : []
  const [selected,setSelected] = useState<Row>()
  const [status,setStatus] = useState('待处理')
  const [note,setNote] = useState('')
  const [revision,setRevision] = useState(0)
  const [listPage,setListPage]=useState(1)
  const [listTotal,setListTotal]=useState(0)
  const clearSession = useCallback(() => {
    generation.current++; setBusy(false); setAuth(undefined); setOverview(undefined); setLoadedRows({page:'',rows:[]}); setSelected(undefined); setNote(''); setStatus('待处理'); setPage('overview'); setModule('all');setListPage(1);setListTotal(0)
  }, [])
  useEffect(()=>{void api<Auth>('auth/me').then(setAuth).catch(()=>undefined).finally(()=>setChecking(false))},[])
  const load = useCallback(async()=>{
    if (!auth || ['profile','maintenance'].includes(page)) return
    const request = ++generation.current
    setBusy(true);setError('');setSelected(undefined);setLoadedRows({page,rows:[]});setOverview(undefined)
    try { const current = await api<Auth>('auth/me'); if(generation.current!==request)return; if(JSON.stringify(current)!==JSON.stringify(auth)){setAuth(current);setPage('overview');setModule('all');return} const query = new URLSearchParams({module:page==='modules'?'all':module,from,to,...(['feedback','errors','audit'].includes(page)?{page:String(listPage)}:{})}); if (page === 'overview') { const result = await api<Overview>('admin/overview?'+query); if (generation.current === request) setOverview(result) } else { const result=await api<Row[]|{rows:Row[];total:number}>('admin/'+page+'?'+query);if(generation.current===request){setLoadedRows({page,rows:Array.isArray(result)?result:result.rows});setListTotal(Array.isArray(result)?result.length:result.total)} } }
    catch(e) {if(generation.current===request){if(e instanceof Error && 'status' in e && e.status===401)clearSession();setError(e instanceof Error?e.message:'加载失败')}}
    finally {if(generation.current===request)setBusy(false)}
  },[auth,page,module,from,to,listPage,clearSession])
  useEffect(()=>{void load()},[load,revision])
  useEffect(()=>{
    if(!auth)return
    const refresh=()=>{
      if(document.visibilityState==='hidden'){setChecking(true);generation.current++;setSelected(undefined);setOverview(undefined);setLoadedRows({page:'',rows:[]});return}
      setChecking(true)
      void api<Auth>('auth/me').then(current=>{if(JSON.stringify(current)!==JSON.stringify(auth)){setPage('overview');setModule('all');setListPage(1)}setAuth(current);setRevision(n=>n+1)}).catch(()=>clearSession()).finally(()=>setChecking(false))
    }
    document.addEventListener('visibilitychange',refresh)
    return()=>document.removeEventListener('visibilitychange',refresh)
  },[auth,clearSession])

  useEffect(()=>{ if(selected) detailDialog.current?.showModal(); else detailDialog.current?.close() },[selected])
  async function mutate(path:string,body:unknown) {
    setBusy(true);setError('')
    try { await api('admin/'+path,body,auth?.csrf);setRevision(n=>n+1);setSelected(undefined) }
    catch(e) {if(e instanceof Error && 'status' in e && e.status===401)clearSession();setError(e instanceof Error?e.message:'保存失败')}
    finally {setBusy(false)}
  }
  const linkToken = new URLSearchParams(window.location.hash.split('?')[1]??'').get('token')
  if(linkToken)return <AccountLink token={linkToken}/>
  if (checking) return <div className="jx-admin-login">正在检查会话…</div>
  if (!auth) return <div className="jx-admin-login"><form onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);setBusy(true);setError('');void api<Auth>('auth/login',Object.fromEntries(form)).then(setAuth).catch(e=>setError(e instanceof Error?e.message:'登录失败')).finally(()=>setBusy(false))}}><a href="#/">JX TOOLS</a><h1>管理后台</h1><label>账号<input name="name" autoComplete="username" required /></label><label>密码<input name="password" type="password" autoComplete="current-password" required /></label><label>验证器验证码<input name="otp" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" /></label><details><summary>使用恢复码</summary><label>一次性恢复码<input name="recovery" type="password" autoComplete="off"/></label></details><button type="button" className="secondary" disabled={busy} onClick={()=>{const form=document.querySelector<HTMLFormElement>('.jx-admin-login form');const identifier=form?new FormData(form).get('name'):'';setBusy(true);void api<{message:string}>('auth/reset-request',{identifier}).then(r=>setError(r.message)).catch(e=>setError(e.message)).finally(()=>setBusy(false))}}>忘记密码</button>{error&&<p role="alert">{error}</p>}<button disabled={busy}>{busy?'登录中…':'登录'}</button></form></div>
  const owner=auth.account.role==='owner', writable=auth.account.role!=='viewer'
  return <div className="jx-admin"><header className="jx-admin-header"><a href="#/">JX <strong>TOOLS</strong></a><span>管理后台</span><div>{auth.account.name} · {roles[auth.account.role]}<button className="secondary" onClick={()=>{setSelected(undefined);setPage('profile')}}>我的账号</button><button className="secondary" onClick={()=>{void api('auth/logout',{},auth.csrf).then(clearSession).catch(e=>setError(String(e)))}}>退出</button></div></header><div className="jx-admin-layout"><aside><nav>{pages.filter(p=>owner||!['accounts','audit','modules','maintenance'].includes(p.id)).map(p=><button className={page===p.id?'active':''} key={p.id} onClick={()=>{setPage(p.id);setListPage(1)}}>{p.label}</button>)}</nav>{owner&&<a href="#/help-admin">考勤帮助内容管理 ↗</a>}<a href="#/attendance">返回考勤工具 ↗</a></aside><main><div className="jx-admin-title"><h1>{page==='profile'?'我的账号':pages.find(p=>p.id===page)?.label}</h1><button className="secondary" onClick={()=>setRevision(n=>n+1)} disabled={busy}>刷新</button></div>{!['accounts','modules','profile','maintenance'].includes(page)&&<div className="jx-admin-filters">{page!=='audit'&&<label>模块<select value={module} onChange={e=>{setModule(e.target.value);setListPage(1)}}><option value="all">全部模块</option>{Object.entries(moduleNames).filter(([id])=>owner||auth.account.modules.includes(id)).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>}<label>开始日期<input type="date" value={from} max={to} onChange={e=>{setFrom(e.target.value);setListPage(1)}}/></label><label>结束日期<input type="date" value={to} min={from} onChange={e=>{setTo(e.target.value);setListPage(1)}}/></label><small>北京时间</small></div>}{error&&<div className="jx-admin-error" role="alert">{error} <button className="secondary" onClick={()=>setRevision(n=>n+1)}>重试</button></div>}{busy&&<p role="status">正在处理…</p>}
    {page==='maintenance'&&owner&&<Maintenance key={revision} csrf={auth.csrf}/>}
    {page==='profile'&&<AccountSecurity key={revision} csrf={auth.csrf} onRelogin={clearSession}/>}
    {page==='overview'&&overview&&<OverviewPanel overview={overview} module={module} owner={owner} busy={busy} onStatus={(id,status)=>void mutate('improvements',{id,status,expectedRevision:overview.suggestions.find(s=>s.id===id)?.revision??0})}/>}
    {page==='modules'&&<section className="jx-admin-panel"><table><thead><tr><th>模块</th><th>接入状态</th><th>统计采集</th></tr></thead><tbody>{rows.map(r=><tr key={String(r.id)}><td>{moduleNames[String(r.id)]}</td><td>{r.integrated?'已接入':'未接入'}</td><td><label className="jx-admin-switch"><input role="switch" aria-label={moduleNames[String(r.id)]+'统计采集'} type="checkbox" disabled={!owner||!r.integrated||busy} checked={!!r.enabled} onChange={e=>void mutate('modules',{id:r.id,enabled:e.target.checked})}/><span aria-hidden="true"/>{r.integrated?(r.enabled?'采集中':'已暂停'):'未接入'}</label></td></tr>)}</tbody></table><p className="jx-admin-muted">暂停统计采集不影响前端工具和问题反馈。</p></section>}
    {['feedback','errors','audit'].includes(page)&&<section className="jx-admin-panel"><div className="jx-admin-table"><table><thead><tr>{(page==='audit'?['时间','账号','操作','对象']:['时间','模块','步骤','版本',page==='feedback'?'问题描述':'错误代码','状态','操作']).map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={String(r.id)}><td>{new Date(String(r.at)).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</td>{page==='audit'?<><td>{r.actor}</td><td>{r.action}</td><td>{r.target}</td></>:<><td>{moduleNames[String(r.module)]}</td><td>{stages[String(r.stage)]}</td><td>{r.version}</td><td className="jx-admin-excerpt">{String(r.description??r.code)}</td><td>{r.status}</td><td><button className="secondary" onClick={()=>{setSelected(r);setStatus(String(r.status));setNote(String(r.note??''))}}>查看</button></td></>}</tr>)}</tbody></table></div>{!busy&&!rows.length&&<p className="jx-admin-empty">{error?'暂未取得数据':'所选范围暂无记录'}</p>}</section>}
    {['feedback','errors','audit'].includes(page)&&<div className="jx-account-actions"><span>共 {listTotal} 条 · 第 {listPage} 页</span><button className="secondary" disabled={busy||listPage<=1} onClick={()=>setListPage(n=>n-1)}>上一页</button><button className="secondary" disabled={busy||listPage*25>=listTotal} onClick={()=>setListPage(n=>n+1)}>下一页</button></div>}
    {page==='accounts'&&<section className="jx-admin-panel"><h2>管理员账号</h2><p className="jx-admin-muted">主管理员管理全站；运营客服处理授权模块问题；只读账号仅查看。</p><table><thead><tr><th>账号</th><th>角色</th><th>模块权限</th><th>状态</th><th>操作</th></tr></thead><tbody>{rows.map(r=><tr key={String(r.id)}><td>{r.name}</td><td>{roles[String(r.role)]}</td><td>{r.role==='owner'?'全部模块':(r.modules as string[]).map(m=>moduleNames[m]).join('、')||'无'}</td><td>{r.pending?'待激活':r.disabled?'已停用':'启用'}</td><td>{r.role!=='owner'&&<><button className="secondary" onClick={()=>setSelected(r)}>管理权限</button><button className="secondary" onClick={()=>setSelected({...r,recover:true})}>{r.pending?'重发邀请':'恢复账号'}</button></>}</td></tr>)}</tbody></table><button onClick={()=>{setSelected({id:'',name:'',role:'viewer',modules:[],disabled:false})}}>新增账号</button></section>}
  </main></div><dialog ref={detailDialog} onCancel={()=>setSelected(undefined)} className="jx-admin-detail" aria-label={page==='accounts'?(selected?.recover?'恢复账号':selected?.id?'编辑账号':'新增账号'):'记录详情'}>{selected&&<><header><h2>{page==='accounts'?(selected?.recover?'恢复账号':selected?.id?'编辑账号':'新增账号'):'记录详情'}</h2><button className="secondary" onClick={()=>setSelected(undefined)}>关闭</button></header>{page==='accounts'?<AccountForm key={String(selected.id)} account={selected} busy={busy} onCancel={()=>setSelected(undefined)} onSave={body=>void mutate(selected.id&&!selected.recover?'accounts':'invite',body)}/>:<><p>{String(selected.description??selected.code)}</p>{selected.contact&&<p>联系方式：{selected.contact}</p>}{writable?<><label>处理状态<select value={status} onChange={e=>setStatus(e.target.value)}>{statusOptions.map(x=><option key={x}>{x}</option>)}</select></label><label>内部处理记录<textarea value={note} maxLength={2000} onChange={e=>setNote(e.target.value)}/></label></>:<><p>处理状态：{status}</p><p>内部处理记录：{note||'—'}</p></>}{writable&&<button disabled={busy} onClick={()=>void mutate(page,{id:selected.id,status,note,expectedRevision:selected.revision??0})}>保存</button>}</>}{error&&<p role="alert">{error}</p>}</>}</dialog></div>
}
