import { AccountForm } from './AccountForm'
import { enrollment } from './totp'
import { useCallback, useEffect, useState, useRef } from 'react'
import { api, moduleNames } from '../operations/client'
import './admin.css'
type Account = {id:string;name:string;role:'owner'|'operator'|'viewer';modules:string[];disabled:boolean}
type Auth = {account:Account;csrf:string}
type Row = Record<string,string|number|boolean|string[]>
type Suggestion = {id:string;title:string;evidence:string;certainty:string;action:string;metric:string;status:string}
type Overview = {devices:number;newDevices:number;returningDevices:number;operations:number;success:number;failures:number;cancelled:number;exports:number;flowStarts:number;flowCompleted:number;insufficient:boolean;versions:string[];suggestions:Suggestion[];stages:{stage:string;count:number}[];modules:{id:string;integrated:boolean;enabled:boolean;devices:number;exports:number;failures:number}[]}
const pages = [{id:'overview',label:'数据概览'},{id:'feedback',label:'问题反馈'},{id:'errors',label:'错误记录'},{id:'modules',label:'统计设置'},{id:'accounts',label:'账号与权限'},{id:'audit',label:'操作日志'}]
const statusOptions = ['待处理','处理中','待验证','已完成']
const stages:Record<string,string> = {import:'导入考勤',rules:'确认规则',review:'核对与补充',export:'导出报表',visit:'进入工具'}
const roles:Record<string,string> = {owner:'主管理员',operator:'运营客服',viewer:'只读'}
const shanghaiDay = () => new Date(Date.now()+8*3600000).toISOString().slice(0,10)
export function Admin() {
  const detailDialog = useRef<HTMLDialogElement>(null)
  const generation = useRef(0)
  const [enroll,setEnroll] = useState<{hex:string;key:string}>()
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
  useEffect(()=>{void api<Auth>('auth/me').then(setAuth).catch(()=>undefined).finally(()=>setChecking(false))},[])
  const load = useCallback(async()=>{
    if (!auth) return
    const request = ++generation.current
    setBusy(true);setError('');setSelected(undefined);setLoadedRows({page,rows:[]});setOverview(undefined)
    try { const query = new URLSearchParams({module:page==='modules'?'all':module,from,to}); if (page === 'overview') { const result = await api<Overview>('admin/overview?'+query); if (generation.current === request) setOverview(result) } else { const result=await api<Row[]>('admin/'+page+'?'+query);if(generation.current===request)setLoadedRows({page,rows:result}) } }
    catch(e) {if(generation.current===request)setError(e instanceof Error?e.message:'加载失败')}
    finally {if(generation.current===request)setBusy(false)}
  },[auth,page,module,from,to])
  useEffect(()=>{void load()},[load,revision])
  useEffect(()=>{ if(selected) detailDialog.current?.showModal(); else detailDialog.current?.close() },[selected])
  async function mutate(path:string,body:unknown) {
    setBusy(true);setError('')
    try { await api('admin/'+path,body,auth?.csrf);setRevision(n=>n+1);setSelected(undefined) }
    catch(e) {setError(e instanceof Error?e.message:'保存失败')}
    finally {setBusy(false)}
  }
  if (checking) return <div className="jx-admin-login">正在检查会话…</div>
  if (!auth) return <div className="jx-admin-login"><form onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);setBusy(true);setError('');void api<Auth>('auth/login',Object.fromEntries(form)).then(setAuth).catch(e=>setError(e instanceof Error?e.message:'登录失败')).finally(()=>setBusy(false))}}><a href="#/">JX TOOLS</a><h1>管理后台</h1><label>账号<input name="name" autoComplete="username" required /></label><label>密码<input name="password" type="password" autoComplete="current-password" required /></label><label>验证器验证码<input name="otp" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required /></label>{error&&<p role="alert">{error}</p>}<button disabled={busy}>{busy?'登录中…':'登录'}</button></form></div>
  const owner=auth.account.role==='owner', writable=auth.account.role!=='viewer'
  return <div className="jx-admin"><header className="jx-admin-header"><a href="#/">JX <strong>TOOLS</strong></a><span>管理后台</span><div>{auth.account.name} · {roles[auth.account.role]}<button className="secondary" onClick={()=>{void api('auth/logout',{},auth.csrf).then(()=>setAuth(undefined)).catch(e=>setError(String(e)))}}>退出</button></div></header><div className="jx-admin-layout"><aside><nav>{pages.filter(p=>owner||!['accounts','audit'].includes(p.id)).map(p=><button className={page===p.id?'active':''} key={p.id} onClick={()=>setPage(p.id)}>{p.label}</button>)}</nav><a href="#/attendance">返回考勤工具 ↗</a></aside><main><div className="jx-admin-title"><h1>{pages.find(p=>p.id===page)?.label}</h1><button className="secondary" onClick={()=>setRevision(n=>n+1)} disabled={busy}>刷新</button></div>{!['accounts','audit','modules'].includes(page)&&<div className="jx-admin-filters"><label>模块<select value={module} onChange={e=>setModule(e.target.value)}><option value="all">全部模块</option>{Object.entries(moduleNames).filter(([id])=>owner||auth.account.modules.includes(id)).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label><label>开始日期<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label><label>结束日期<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)}/></label><small>北京时间</small></div>}{error&&<div className="jx-admin-error" role="alert">{error} <button className="secondary" onClick={()=>setRevision(n=>n+1)}>重试</button></div>}{busy&&<p role="status">正在处理…</p>}
    {page==='overview'&&overview&&<><div className="jx-admin-cards">{[['使用设备',overview.devices],['新设备 / 回访设备',`${overview.newDevices} / ${overview.returningDevices}`],['操作次数',overview.operations],['成功率',overview.success+overview.failures?`${(100*overview.success/(overview.success+overview.failures)).toFixed(1)}%`:'—'],['导出设备',overview.exports],['失败 / 取消',`${overview.failures} / ${overview.cancelled}`]].map(([label,value])=><section key={label}><span>{label}</span><strong>{value}</strong></section>)}</div><div className="jx-admin-columns"><section className="jx-admin-panel"><h2>使用流程</h2><div className="jx-admin-flow">{overview.stages.map(s=><div key={s.stage}><span>{stages[s.stage]}</span><strong>{s.count}</strong><meter min={0} max={Math.max(1,...overview.stages.map(x=>x.count))} value={s.count}/></div>)}</div><p className="jx-admin-muted">本期开始的流程：{overview.flowStarts}；其中已导出：{overview.flowCompleted}。各步骤按流程去重，允许跨期导入。</p></section><section className="jx-admin-panel"><h2>统计口径</h2><p>使用人数以浏览器设备标识估算，不能代表真实人数；全部模块按设备去重。</p><p>成功率 = 成功 ÷（成功 + 失败），取消不计入分母。离线版本不参与统计。</p><p>考勤按月使用，回访请结合完整考勤周期观察。</p><p>版本：{overview.versions.join('、')||'暂无数据'}</p></section></div><section className="jx-admin-panel"><h2>模块使用</h2><table><thead><tr><th>模块</th><th>接入状态</th><th>使用设备</th><th>导出设备</th><th>失败次数</th></tr></thead><tbody>{overview.modules.map(m=><tr key={m.id}><td>{moduleNames[m.id]}</td><td>{m.integrated?(m.enabled?'采集中':'暂停采集'):'未接入'}</td><td>{m.integrated?m.devices:'—'}</td><td>{m.integrated?m.exports:'—'}</td><td>{m.integrated?m.failures:'—'}</td></tr>)}</tbody></table></section><section className="jx-admin-panel"><h2>优先改善</h2>{!overview.suggestions.length&&<p className="jx-admin-muted">{overview.insufficient?'数据不足，先观察一个完整考勤周期。':'本期暂无触发改善规则的问题。'}</p>}{overview.suggestions.map(s=><details className="jx-admin-suggestion" key={s.id}><summary><strong>{s.title}</strong><span>{s.certainty} · {s.status}</span></summary><p>依据：{s.evidence}</p><p>建议：{s.action}</p><p>验证指标：{s.metric}</p>{owner&&<label>处理状态<select disabled={busy} value={s.status} onChange={e=>void mutate('improvements',{id:s.id,status:e.target.value})}>{statusOptions.map(x=><option key={x}>{x}</option>)}</select></label>}</details>)}</section></>}
    {page==='modules'&&<section className="jx-admin-panel"><table><thead><tr><th>模块</th><th>接入状态</th><th>统计采集</th></tr></thead><tbody>{rows.map(r=><tr key={String(r.id)}><td>{moduleNames[String(r.id)]}</td><td>{r.integrated?'已接入':'未接入'}</td><td><label className="jx-admin-switch"><input role="switch" aria-label={moduleNames[String(r.id)]+'统计采集'} type="checkbox" disabled={!owner||!r.integrated||busy} checked={!!r.enabled} onChange={e=>void mutate('modules',{id:r.id,enabled:e.target.checked})}/><span aria-hidden="true"/>{r.integrated?(r.enabled?'采集中':'已暂停'):'未接入'}</label></td></tr>)}</tbody></table><p className="jx-admin-muted">暂停统计采集不影响前端工具和问题反馈。</p></section>}
    {['feedback','errors','audit'].includes(page)&&<section className="jx-admin-panel"><div className="jx-admin-table"><table><thead><tr>{(page==='audit'?['时间','账号','操作','对象']:['时间','模块','步骤','版本',page==='feedback'?'问题描述':'错误代码','状态','操作']).map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={String(r.id)}><td>{new Date(String(r.at)).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</td>{page==='audit'?<><td>{r.actor}</td><td>{r.action}</td><td>{r.target}</td></>:<><td>{moduleNames[String(r.module)]}</td><td>{stages[String(r.stage)]}</td><td>{r.version}</td><td className="jx-admin-excerpt">{String(r.description??r.code)}</td><td>{r.status}</td><td><button className="secondary" onClick={()=>{setSelected(r);setStatus(String(r.status));setNote(String(r.note??''))}}>查看</button></td></>}</tr>)}</tbody></table></div>{!busy&&!rows.length&&<p className="jx-admin-empty">{error?'暂未取得数据':'所选范围暂无记录'}</p>}</section>}
    {page==='accounts'&&<section className="jx-admin-panel"><h2>管理员账号</h2><p className="jx-admin-muted">主管理员管理全站；运营客服处理授权模块问题；只读账号仅查看。</p><table><thead><tr><th>账号</th><th>角色</th><th>模块权限</th><th>状态</th><th>操作</th></tr></thead><tbody>{rows.map(r=><tr key={String(r.id)}><td>{r.name}</td><td>{roles[String(r.role)]}</td><td>{r.role==='owner'?'全部模块':(r.modules as string[]).map(m=>moduleNames[m]).join('、')||'无'}</td><td>{r.disabled?'已停用':'启用'}</td><td>{r.role!=='owner'&&<button className="secondary" onClick={()=>setSelected(r)}>管理权限</button>}</td></tr>)}</tbody></table><button onClick={()=>{setEnroll(enrollment());setSelected({id:'',name:'',role:'viewer',modules:[],disabled:false})}}>新增账号</button></section>}
  </main></div><dialog ref={detailDialog} onCancel={()=>setSelected(undefined)} className="jx-admin-detail" aria-label={page==='accounts'?(selected?.id?'编辑账号':'新增账号'):'记录详情'}>{selected&&<><header><h2>{page==='accounts'?(selected?.id?'编辑账号':'新增账号'):'记录详情'}</h2><button className="secondary" onClick={()=>setSelected(undefined)}>关闭</button></header>{page==='accounts'?<AccountForm key={String(selected.id)} account={selected} enrollment={enroll} busy={busy} onCancel={()=>setSelected(undefined)} onSave={body=>void mutate('accounts',body)}/>:<><p>{String(selected.description??selected.code)}</p>{selected.contact&&<p>联系方式：{selected.contact}</p>}<label>处理状态<select value={status} disabled={!writable} onChange={e=>setStatus(e.target.value)}>{statusOptions.map(x=><option key={x}>{x}</option>)}</select></label><label>内部处理记录<textarea value={note} maxLength={2000} readOnly={!writable} onChange={e=>setNote(e.target.value)}/></label>{writable&&<button disabled={busy} onClick={()=>void mutate(page,{id:selected.id,status,note})}>保存</button>}</>}{error&&<p role="alert">{error}</p>}</>}</dialog></div>
}
