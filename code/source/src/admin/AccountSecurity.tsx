import { useCallback, useEffect, useState } from 'react'
import { api } from '../operations/client'

type Profile = {name:string;role:string;email:string;emailVerified:boolean;recoveryRemaining:number;mailConfigured:boolean;sessions:{id:string;device:string;lastSeen?:number;expires:number;current:boolean}[]}
type Result = {message?:string;recoveryCodes?:string[];key?:string;relogin?:boolean}
const titles:Record<string,string>={password:'修改密码',email:'更换邮箱',recovery:'重新生成恢复码','totp-start':'更换验证器','totp-finish':'确认新验证器'}
const roles:Record<string,string>={owner:'主管理员',operator:'运营客服',viewer:'只读'}
export function RecoveryCodes({codes,onDone}:{codes:string[];onDone:()=>void}) {
  const [saved,setSaved]=useState(false)
  return <section className="jx-admin-panel"><h2>保存恢复码</h2><p>仅显示这一次，每个恢复码只能使用一次。请离线保管，不要发送给他人。</p><div className="jx-recovery-codes">{codes.map(code=><code key={code}>{code}</code>)}</div><div className="jx-account-actions"><button className="secondary" onClick={()=>{const blob=new Blob(['JX TOOLS 恢复码\n'+codes.join('\n')],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='JX-recovery-codes.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}}>下载恢复码</button><label><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/>我已妥善保存</label><button disabled={!saved} onClick={onDone}>完成</button></div></section>
}
export function AccountSecurity({csrf,onRelogin}:{csrf:string;onRelogin:()=>void}) {
  const [profile,setProfile]=useState<Profile>(),[action,setAction]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[result,setResult]=useState<Result>({})
  const load=useCallback(()=>api<Profile>('account/profile').then(setProfile).catch(e=>setError(e.message)),[])
  useEffect(()=>{void load()},[load])
  async function submit(path:string,body:unknown) {
    setBusy(true);setError('');setMessage('')
    try {const r=await api<Result>('account/'+path,body,csrf);setResult(r);setMessage(r.message??'已完成');if(r.key)setAction('totp-finish');else setAction('');if(r.relogin&&!r.recoveryCodes)onRelogin();else if(!r.relogin) await load()}
    catch(e){setError(e instanceof Error?e.message:'操作失败')}finally{setBusy(false)}
  }
  if(!profile)return <p role="status">{error||'正在加载账号…'}</p>
  return <>
    {error&&<p className="jx-admin-error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {result.recoveryCodes?<RecoveryCodes codes={result.recoveryCodes} onDone={()=>{const relogin=result.relogin;setResult({});if(relogin)onRelogin()}}/>:<>
    <section className="jx-admin-panel"><h2>账号信息</h2><div className="jx-security-info"><div><span>账号</span><strong>{profile.name}</strong></div><div><span>角色</span><strong>{roles[profile.role]}</strong></div><div><span>邮箱</span><strong>{profile.email||'未绑定'}</strong></div><div><span>{profile.emailVerified?'已验证':'未验证'}</span><button className="secondary" disabled={busy||!profile.mailConfigured} onClick={()=>{setAction('email');setResult({})}}>更换邮箱</button></div></div>{!profile.mailConfigured&&<p className="jx-admin-muted">邮件服务尚未配置，邮箱绑定和找回密码暂不可用。</p>}</section>
    <section className="jx-admin-panel"><h2>登录安全</h2><div className="jx-security-row"><span>登录密码</span><span>已设置</span><button className="secondary" disabled={busy} onClick={()=>{setAction('password');setResult({})}}>修改密码</button></div><div className="jx-security-row"><span>验证器</span><span>已绑定</span><button className="secondary" disabled={busy} onClick={()=>{setAction('totp-start');setResult({})}}>更换验证器</button></div><div className="jx-security-row"><span>恢复码</span><span>{profile.recoveryRemaining?`剩余 ${profile.recoveryRemaining} 个`:'未生成'}</span><button className="secondary" disabled={busy} onClick={()=>{setAction('recovery');setResult({})}}>重新生成</button></div></section>
    {action&&<section className="jx-admin-panel"><h2>{titles[action]}</h2><form key={action} className="jx-security-form" onSubmit={event=>{event.preventDefault();const body=Object.fromEntries(new FormData(event.currentTarget));if(action==='password'&&body.newPassword!==body.confirmPassword){setError('两次新密码不一致');return}void submit(action,body)}}>
      {result.key&&<label>新验证器手动设置密钥<input readOnly value={result.key}/><small>基于时间、6位、30秒；输入新验证器验证码完成更换。</small></label>}
      <label>当前密码<input type="password" name="password" autoComplete="current-password" required maxLength={200}/></label><label>当前动态码或恢复码<input name="proof" type="password" autoComplete="off" required maxLength={64}/></label>
      {action==='password'&&<><label>新密码<input name="newPassword" type="password" minLength={14} maxLength={200} autoComplete="new-password" required/></label><label>确认新密码<input name="confirmPassword" type="password" minLength={14} maxLength={200} autoComplete="new-password" required/></label></>}
      {action==='email'&&<label>新邮箱<input name="email" type="email" maxLength={254} required autoComplete="email"/></label>}
      {action==='totp-finish'&&<label>新验证器验证码<input name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required/></label>}
      <div className="jx-account-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setAction('');setResult({})}}>取消</button><button disabled={busy}>{busy?'处理中…':'确认'}</button></div>
    </form></section>}
    <section className="jx-admin-panel"><div className="jx-admin-title"><h2>登录会话</h2><button className="secondary" disabled={busy} onClick={()=>void submit('revoke-others',{})}>退出其他会话</button></div><div className="jx-admin-table"><table><thead><tr><th>设备</th><th>最近活动</th><th>状态</th><th>操作</th></tr></thead><tbody>{profile.sessions.map(s=><tr key={s.id}><td>{s.device}</td><td>{s.lastSeen?new Date(s.lastSeen).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'—'}</td><td>{s.current?'当前会话':'已登录'}</td><td>{s.current?'—':<button className="secondary" disabled={busy} onClick={()=>void submit('revoke-session',{id:s.id})}>退出</button>}</td></tr>)}</tbody></table></div></section>
    </>}
  </>
}

export function AccountLink({token}:{token:string}) {
  const [purpose,setPurpose]=useState(''),[key,setKey]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[result,setResult]=useState<Result>({}),[done,setDone]=useState(false)
  useEffect(()=>{let active=true;void api<{purpose:string}>('auth/link-info',{token}).then(r=>{if(active)setPurpose(r.purpose)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[token])
  return <div className="jx-admin-login"><main className="jx-link-card"><a href="#/admin">JX TOOLS · 返回登录</a><h1>{purpose==='invite'?'激活管理账号':purpose==='reset'?'重置密码':'验证邮箱'}</h1>{error&&<p role="alert">{error}</p>}{result.recoveryCodes?<RecoveryCodes codes={result.recoveryCodes} onDone={()=>{window.location.hash='/admin'}}/>:done?<p role="status">{result.message||'已完成，请返回登录。'}</p>:purpose&&<form onSubmit={event=>{event.preventDefault();const body=Object.fromEntries(new FormData(event.currentTarget));if(body.newPassword!==body.confirmPassword){setError('两次密码不一致');return}setBusy(true);setError('');void api<Result>('auth/link-complete',{...body,token}).then(r=>{setResult(r);setDone(true)}).catch(e=>setError(e.message)).finally(()=>setBusy(false))}}>
    {['invite','reset'].includes(purpose)&&<><label>新密码<input name="newPassword" type="password" required minLength={14} maxLength={200} autoComplete="new-password"/></label><label>确认新密码<input name="confirmPassword" type="password" required minLength={14} maxLength={200} autoComplete="new-password"/></label></>}
    {purpose==='reset'&&<label>验证器动态码或恢复码<input type="password" name="proof" required autoComplete="off"/></label>}
    {purpose==='invite'&&<>{!key?<button type="button" className="secondary" disabled={busy} onClick={()=>{setBusy(true);void api<{key:string}>('auth/invite-enrollment',{token}).then(r=>setKey(r.key)).catch(e=>setError(e.message)).finally(()=>setBusy(false))}}>设置验证器</button>:<label>验证器手动密钥<input value={key} readOnly/><small>在验证器中添加：基于时间、6位、30秒。</small></label>}<label>新验证器验证码<input name="code" required inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code"/></label></>}
    <button disabled={busy||(purpose==='invite'&&!key)}>{busy?'处理中…':'确认'}</button>
  </form>}</main></div>
}
