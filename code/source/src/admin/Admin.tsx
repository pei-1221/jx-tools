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
/** 以北京时间生成后台筛选用的日期。 */
const shanghaiDay = () => new Date(Date.now()+8*3600000).toISOString().slice(0,10)
/** 根据登录身份与模块范围组织后台导航和内容。 */
export function Admin() {
  const detailDialog = useRef<HTMLDialogElement>(null)
  const generation = useRef(0)
  const [auth,setAuth] = useState<Auth>()
  const [useRecovery, setUseRecovery] = useState(false)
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
  const clearSession = useCallback(/* 按依赖复用操作方法，更新忙碌状态为假，更新auth。 */ () => {
    generation.current++; setUseRecovery(false); setError(''); setBusy(false); setAuth(undefined); setOverview(undefined); setLoadedRows({page:'',rows:[]}); setSelected(undefined); setNote(''); setStatus('待处理'); setPage('overview'); setModule('all');setListPage(1);setListTotal(0)
  }, [])
  useEffect(/* 进入管理页时读取当前服务端会话，结束身份检查后展示可用界面。 */ ()=>{void api<Auth>('auth/me').then(setAuth).catch(/* 会话不可用时沿用未登录状态。 */ ()=>undefined).finally(/* 结束时释放占用或重置状态，更新checking为假。 */ ()=>setChecking(false))},[])
  const load = useCallback(/* 按依赖复用操作方法，更新忙碌状态为真，更新错误信息为“”。 */ async()=>{
    if (!auth || ['profile','maintenance'].includes(page)) return
    const request = ++generation.current
    setBusy(true);setError('');setSelected(undefined);setLoadedRows({page,rows:[]});setOverview(undefined)
    try { const current = await api<Auth>('auth/me'); if(generation.current!==request)return; if(JSON.stringify(current)!==JSON.stringify(auth)){setAuth(current);setPage('overview');setModule('all');return} const query = new URLSearchParams({module:page==='modules'?'all':module,from,to,...(['feedback','errors','audit'].includes(page)?{page:String(listPage)}:{})}); if (page === 'overview') { const result = await api<Overview>('admin/overview?'+query); if (generation.current === request) setOverview(result) } else { const result=await api<Row[]|{rows:Row[];total:number}>('admin/'+page+'?'+query);if(generation.current===request){setLoadedRows({page,rows:Array.isArray(result)?result:result.rows});setListTotal(Array.isArray(result)?result.length:result.total)} } }
    catch(e) {if(generation.current===request){if(e instanceof Error && 'status' in e && e.status===401)clearSession();setError(e instanceof Error?e.message:'加载失败')}}
    finally {if(generation.current===request)setBusy(false)}
  },[auth,page,module,from,to,listPage,clearSession])
  useEffect(/* 切换数据查询或刷新标记时重新获取当前权限范围内的数据。 */ ()=>{void load()},[load,revision])
  useEffect(/* 同步组件与外部状态，注册事件监听。 */ ()=>{
    if(!auth)return
    /** 重取当前页数据，避免过期请求覆盖新状态。 */
    const refresh=()=>{
      if(document.visibilityState==='hidden'){setChecking(true);generation.current++;setSelected(undefined);setOverview(undefined);setLoadedRows({page:'',rows:[]});return}
      setChecking(true)
      void api<Auth>('auth/me').then(/* 成功返回后，序列化数据，更新页码为“overview”。 */ current=>{if(JSON.stringify(current)!==JSON.stringify(auth)){setPage('overview');setModule('all');setListPage(1)}setAuth(current);setRevision(/* 增加刷新序号，使依赖旧修订的查询重新读取。 */ n=>n+1)}).catch(/* 续期失败时清理失效的本地登录显示状态。 */ ()=>clearSession()).finally(/* 结束时释放占用或重置状态，更新checking为假。 */ ()=>setChecking(false))
    }
    document.addEventListener('visibilitychange',refresh)
    return/* 退出当前作用域时，解绑事件监听。 */ ()=>document.removeEventListener('visibilitychange',refresh)
  },[auth,clearSession])

  useEffect(/* 同步组件与外部状态，打开模态窗口，关闭当前资源。 */ ()=>{ if(selected) detailDialog.current?.showModal(); else detailDialog.current?.close() },[selected])
  /** 提交管理变更并更新页面数据。 */
  async function mutate(path:string,body:unknown) {
    setBusy(true);setError('')
    try { await api('admin/'+path,body,auth?.csrf);setRevision(/* 增加刷新序号，使依赖旧修订的查询重新读取。 */ n=>n+1);setSelected(undefined) }
    catch(e) {if(e instanceof Error && 'status' in e && e.status===401)clearSession();setError(e instanceof Error?e.message:'保存失败')}
    finally {setBusy(false)}
  }
  const linkToken = new URLSearchParams(window.location.hash.split('?')[1]??'').get('token')
  if(linkToken)return <AccountLink token={linkToken}/>
  if (checking) return <div className="jx-admin-login">正在检查会话…</div>
  if (!auth) return <main className="jx-admin-login">
    <form className="jx-sign-in" onSubmit={/* 提交密码和选中的一种二次验证凭证。 */ event => {
      event.preventDefault()
      if (busy) return
      const values = Object.fromEntries(new FormData(event.currentTarget))
      setBusy(true)
      setError('')
      void api<Auth>('auth/login', values).then(setAuth)
        .catch(/* 显示服务器返回的登录结果。 */ cause => setError(cause instanceof Error ? cause.message : '登录失败'))
        .finally(/* 允许再次操作。 */ () => setBusy(false))
    }}>
      <div className="jx-login-brand"><span>JX</span> TOOLS</div>
      <h1>统一管理后台</h1>
      <label>管理员账号<input name="name" autoComplete="username" required /></label>
      <label>密码<input name="password" type="password" autoComplete="current-password" required /></label>
      {useRecovery
        ? <label key="recovery">一次性恢复码<input name="recovery" type="password" autoComplete="off" required /></label>
        : <label key="otp">手机验证器动态码<input name="otp" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6 位动态码" autoComplete="one-time-code" required /></label>}
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? '登录中…' : '登录'}</button>
      <div className="jx-login-actions">
        <button type="button" disabled={busy} onClick={/* 切换验证方式并清除上一次提示。 */ () => { setUseRecovery(!useRecovery); setError('') }}>
          {useRecovery ? '返回使用手机验证器' : '无法使用验证器？用恢复码登录'}
        </button>
        <button type="button" disabled={busy} onClick={/* 使用当前表单中的账号申请密码重置。 */ event => {
          const form = event.currentTarget.form!
          const account = form.elements.namedItem('name') as HTMLInputElement
          if (!account.reportValidity()) return
          setBusy(true)
          setError('')
          void api<{ message: string }>('auth/reset-request', { identifier: account.value })
            .then(/* 展示找回密码的受理信息。 */ result => setError(result.message))
            .catch(/* 展示当前可执行的恢复提示。 */ cause => setError(cause instanceof Error ? cause.message : '暂时无法找回密码'))
            .finally(/* 释放找回密码操作状态。 */ () => setBusy(false))
        }}>找回密码</button>
      </div>
    </form>
  </main>
  const owner=auth.account.role==='owner', writable=auth.account.role!=='viewer'
  return <div className="jx-admin"><header className="jx-admin-header"><a href="#/">JX <strong>TOOLS</strong></a><span>管理后台</span><div>{auth.account.name} · {roles[auth.account.role]}<button className="secondary" onClick={/* 点击时，更新选中项，更新页码为“profile”。 */ ()=>{setSelected(undefined);setPage('profile')}}>我的账号</button><button className="secondary" onClick={/* 点击时，调用站点业务接口并检查响应。 */ ()=>{void api('auth/logout',{},auth.csrf).then(clearSession).catch(/* 将本次请求失败的原因展示给操作者。 */ e=>setError(String(e)))}}>退出</button></div></header><div className="jx-admin-layout"><aside><nav>{pages.filter(/* 主管理员显示全部栏目，其他角色隐藏账号、审计、统计设置和维护入口。 */ p=>owner||!['accounts','audit','modules','maintenance'].includes(p.id)).map(/* 只显示当前用户可访问的管理页签。 */ p=><button className={page===p.id?'active':''} key={p.id} onClick={/* 点击时，更新页码，更新listPage为1。 */ ()=>{setPage(p.id);setListPage(1)}}>{p.label}</button>)}</nav>{owner&&<a href="https://jianxutools.cn/jx-usage-admin/index.html" target="_blank" rel="noopener noreferrer">考勤使用统计 ↗</a>}{owner&&<a href="https://jianxutools.cn/#/help-admin" target="_blank" rel="noopener noreferrer">考勤帮助内容管理 ↗</a>}<a href="https://jianxutools.cn/#/attendance" target="_blank" rel="noopener noreferrer">返回考勤工具 ↗</a></aside><main><div className="jx-admin-title"><h1>{page==='profile'?'我的账号':pages.find(/* 查找首个满足“标识等于页码”的记录。 */ p=>p.id===page)?.label}</h1><button className="secondary" onClick={/* 点击时，更新修订号。 */ ()=>setRevision(/* 增加刷新序号，使依赖旧修订的查询重新读取。 */ n=>n+1)} disabled={busy}>刷新</button></div>{!['accounts','modules','profile','maintenance'].includes(page)&&<div className="jx-admin-filters">{page!=='audit'&&<label>模块<select value={module} onChange={/* 输入或选择改变时，更新模块，更新listPage为1。 */ e=>{setModule(e.target.value);setListPage(1)}}><option value="all">全部模块</option>{Object.entries(moduleNames).filter(/* 保留满足“主管理员或模块包含标识”的记录。 */ ([id])=>owner||auth.account.modules.includes(id)).map(/* 模块筛选展示本账号有权查看的业务模块。 */ ([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>}<label>开始日期<input type="date" value={from} max={to} onChange={/* 输入或选择改变时，更新from，更新listPage为1。 */ e=>{setFrom(e.target.value);setListPage(1)}}/></label><label>结束日期<input type="date" value={to} min={from} onChange={/* 输入或选择改变时，更新to，更新listPage为1。 */ e=>{setTo(e.target.value);setListPage(1)}}/></label><small>北京时间</small></div>}{error&&<div className="jx-admin-error" role="alert">{error} <button className="secondary" onClick={/* 点击时，更新修订号。 */ ()=>setRevision(/* 增加刷新序号，使依赖旧修订的查询重新读取。 */ n=>n+1)}>重试</button></div>}{busy&&<p role="status">正在处理…</p>}
    {page==='maintenance'&&owner&&<Maintenance key={revision} csrf={auth.csrf}/>}
    {page==='profile'&&<AccountSecurity key={revision} csrf={auth.csrf} onRelogin={clearSession}/>}
    {page==='overview'&&overview&&<OverviewPanel overview={overview} module={module} owner={owner} busy={busy} onStatus={/* 处理状态变化时，提交管理变更并更新页面数据。 */ (id,status)=>void mutate('improvements',{id,status,expectedRevision:overview.suggestions.find(/* 查找首个满足“标识等于标识”的记录。 */ s=>s.id===id)?.revision??0})}/>}
    {page==='modules'&&<section className="jx-admin-panel"><table><thead><tr><th>模块</th><th>接入状态</th><th>统计采集</th></tr></thead><tbody>{rows.map(/* 按模块展示采集接入状态与统计结果。 */ r=><tr key={String(r.id)}><td>{moduleNames[String(r.id)]}</td><td>{r.integrated?'已接入':'未接入'}</td><td><label className="jx-admin-switch"><input role="switch" aria-label={moduleNames[String(r.id)]+'统计采集'} type="checkbox" disabled={!owner||!r.integrated||busy} checked={!!r.enabled} onChange={/* 输入或选择改变时，提交管理变更并更新页面数据。 */ e=>void mutate('modules',{id:r.id,enabled:e.target.checked})}/><span aria-hidden="true"/>{r.integrated?(r.enabled?'采集中':'已暂停'):'未接入'}</label></td></tr>)}</tbody></table><p className="jx-admin-muted">暂停统计采集不影响前端工具和问题反馈。</p></section>}
    {['feedback','errors','audit'].includes(page)&&<section className="jx-admin-panel"><div className="jx-admin-table"><table><thead><tr>{(page==='audit'?['时间','账号','操作','对象']:['时间','模块','步骤','版本',page==='feedback'?'问题描述':'错误代码','状态','操作']).map(/* 根据反馈或错误类型生成当前表格的列名。 */ x=><th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map(/* 显示工单时间、状态及其可用操作。 */ r=><tr key={String(r.id)}><td>{new Date(String(r.at)).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</td>{page==='audit'?<><td>{r.actor}</td><td>{r.action}</td><td>{r.target}</td></>:<><td>{moduleNames[String(r.module)]}</td><td>{stages[String(r.stage)]}</td><td>{r.version}</td><td className="jx-admin-excerpt">{String(r.description??r.code)}</td><td>{r.status}</td><td><button className="secondary" onClick={/* 点击时，更新选中项，更新状态。 */ ()=>{setSelected(r);setStatus(String(r.status));setNote(String(r.note??''))}}>查看</button></td></>}</tr>)}</tbody></table></div>{!busy&&!rows.length&&<p className="jx-admin-empty">{error?'暂未取得数据':'所选范围暂无记录'}</p>}</section>}
    {['feedback','errors','audit'].includes(page)&&<div className="jx-account-actions"><span>共 {listTotal} 条 · 第 {listPage} 页</span><button className="secondary" disabled={busy||listPage<=1} onClick={/* 点击时，更新listPage。 */ ()=>setListPage(/* 按原状态更新 ListPage，计算 n 与 1 的差。 */ n=>n-1)}>上一页</button><button className="secondary" disabled={busy||listPage*25>=listTotal} onClick={/* 点击时，更新listPage。 */ ()=>setListPage(/* 按原状态更新 ListPage，合并 n 和 1。 */ n=>n+1)}>下一页</button></div>}
    {page==='accounts'&&<section className="jx-admin-panel"><h2>管理员账号</h2><p className="jx-admin-muted">主管理员管理全站；运营客服处理授权模块问题；只读账号仅查看。</p><table><thead><tr><th>账号</th><th>角色</th><th>模块权限</th><th>状态</th><th>操作</th></tr></thead><tbody>{rows.map(/* 列出账号角色、模块授权范围与启用状态。 */ r=><tr key={String(r.id)}><td>{r.name}</td><td>{roles[String(r.role)]}</td><td>{r.role==='owner'?'全部模块':(r.modules as string[]).map(/* 将已授权的模块标识转换为账号管理中显示的名称。 */ m=>moduleNames[m]).join('、')||'无'}</td><td>{r.pending?'待激活':r.disabled?'已停用':'启用'}</td><td>{r.role!=='owner'&&<><button className="secondary" onClick={/* 点击时，更新选中项。 */ ()=>setSelected(r)}>管理权限</button><button className="secondary" onClick={/* 点击时，更新选中项。 */ ()=>setSelected({...r,recover:true})}>{r.pending?'重发邀请':'恢复账号'}</button></>}</td></tr>)}</tbody></table><button onClick={/* 点击时，更新选中项。 */ ()=>{setSelected({id:'',name:'',role:'viewer',modules:[],disabled:false})}}>新增账号</button></section>}
  </main></div><dialog ref={detailDialog} onCancel={/* 取消时，更新选中项。 */ ()=>setSelected(undefined)} className="jx-admin-detail" aria-label={page==='accounts'?(selected?.recover?'恢复账号':selected?.id?'编辑账号':'新增账号'):'记录详情'}>{selected&&<><header><h2>{page==='accounts'?(selected?.recover?'恢复账号':selected?.id?'编辑账号':'新增账号'):'记录详情'}</h2><button className="secondary" onClick={/* 点击时，更新选中项。 */ ()=>setSelected(undefined)}>关闭</button></header>{page==='accounts'?<AccountForm key={String(selected.id)} account={selected} busy={busy} onCancel={/* 取消时，更新选中项。 */ ()=>setSelected(undefined)} onSave={/* 确认保存时，提交管理变更并更新页面数据。 */ body=>void mutate(selected.id&&!selected.recover?'accounts':'invite',body)}/>:<><p>{String(selected.description??selected.code)}</p>{selected.contact&&<p>联系方式：{selected.contact}</p>}{writable?<><label>处理状态<select value={status} onChange={/* 输入或选择改变时，更新状态。 */ e=>setStatus(e.target.value)}>{statusOptions.map(/* 转换 statusOptions 中的每一项，生成下拉选项。 */ x=><option key={x}>{x}</option>)}</select></label><label>内部处理记录<textarea value={note} maxLength={2000} onChange={/* 输入或选择改变时，更新备注。 */ e=>setNote(e.target.value)}/></label></>:<><p>处理状态：{status}</p><p>内部处理记录：{note||'—'}</p></>}{writable&&<button disabled={busy} onClick={/* 点击时，提交管理变更并更新页面数据。 */ ()=>void mutate(page,{id:selected.id,status,note,expectedRevision:selected.revision??0})}>保存</button>}</>}{error&&<p role="alert">{error}</p>}</>}</dialog></div>
}
