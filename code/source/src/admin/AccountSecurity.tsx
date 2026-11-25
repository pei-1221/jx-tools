import { useCallback, useEffect, useState } from 'react'
import { api } from '../operations/client'

type Profile = {name:string;role:string;email:string;emailVerified:boolean;recoveryRemaining:number;mailConfigured:boolean;sessions:{id:string;device:string;lastSeen?:number;expires:number;current:boolean}[]}
type Result = {message?:string;recoveryCodes?:string[];key?:string;relogin?:boolean}
const titles:Record<string,string>={password:'修改密码',email:'更换邮箱',recovery:'重新生成恢复码','totp-start':'更换验证器','totp-finish':'确认新验证器'}
const roles:Record<string,string>={owner:'主管理员',operator:'运营客服',viewer:'只读'}
/** 展示仅供本人保存的恢复码。 */
export function RecoveryCodes({codes,onDone}:{codes:string[];onDone:()=>void}) {
  const [saved,setSaved]=useState(false)
  return <section className="jx-admin-panel"><h2>保存恢复码</h2><p>仅显示这一次，每个恢复码只能使用一次。请离线保管，不要发送给他人。</p><div className="jx-recovery-codes">{codes.map(/* 转换 codes 中的每一项，生成code 组件。 */ code=><code key={code}>{code}</code>)}</div><div className="jx-account-actions"><button className="secondary" onClick={/* 把本次生成的恢复码写入本地文本下载。 */ ()=>{const blob=new Blob(['JX TOOLS 恢复码\n'+codes.join('\n')],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='JX-recovery-codes.txt';a.click();setTimeout(/* 下载触发后释放临时地址，避免恢复码文件长期占用内存。 */ ()=>URL.revokeObjectURL(url),1000)}}>下载恢复码</button><label><input type="checkbox" checked={saved} onChange={/* 输入或选择改变时，更新saved。 */ e=>setSaved(e.target.checked)}/>我已妥善保存</label><button disabled={!saved} onClick={onDone}>完成</button></div></section>
}
/** 管理个人密码、邮箱、会话和第二因素。 */
export function AccountSecurity({csrf,onRelogin}:{csrf:string;onRelogin:()=>void}) {
  const [profile,setProfile]=useState<Profile>(),[action,setAction]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[result,setResult]=useState<Result>({})
  const load=useCallback(/* 按依赖复用操作方法，接收异步错误。 */ ()=>api<Profile>('account/profile').then(setProfile).catch(/* 将本次请求失败的原因展示给操作者。 */ e=>setError(e.message)),[])
  useEffect(/* 当前用户的安全资料读取方法变化时重新加载资料。 */ ()=>{void load()},[load])
  /** 提交当前安全操作并处理结果。 */
  async function submit(path:string,body:unknown) {
    setBusy(true);setError('');setMessage('')
    try {const r=await api<Result>('account/'+path,body,csrf);setResult(r);setMessage(r.message??'已完成');if(r.key)setAction('totp-finish');else setAction('');if(r.relogin&&!r.recoveryCodes)onRelogin();else if(!r.relogin) await load()}
    catch(e){setError(e instanceof Error?e.message:'操作失败')}finally{setBusy(false)}
  }
  if(!profile)return <p role="status">{error||'正在加载账号…'}</p>
  return <>
    {error&&<p className="jx-admin-error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {result.recoveryCodes?<RecoveryCodes codes={result.recoveryCodes} onDone={/* 操作结束时，更新结果，通知调用方执行 onRelogin。 */ ()=>{const relogin=result.relogin;setResult({});if(relogin)onRelogin()}}/>:<>
    <section className="jx-admin-panel"><h2>账号信息</h2><div className="jx-security-info"><div><span>账号</span><strong>{profile.name}</strong></div><div><span>角色</span><strong>{roles[profile.role]}</strong></div><div><span>邮箱</span><strong>{profile.email||'未绑定'}</strong></div><div><span>{profile.emailVerified?'已验证':'未验证'}</span><button className="secondary" disabled={busy||!profile.mailConfigured} onClick={/* 点击时，更新action为“邮箱”，更新结果。 */ ()=>{setAction('email');setResult({})}}>更换邮箱</button></div></div>{!profile.mailConfigured&&<p className="jx-admin-muted">邮件服务尚未配置，邮箱绑定和找回密码暂不可用。</p>}</section>
    <section className="jx-admin-panel"><h2>登录安全</h2><div className="jx-security-row"><span>登录密码</span><span>已设置</span><button className="secondary" disabled={busy} onClick={/* 点击时，更新action为“密码”，更新结果。 */ ()=>{setAction('password');setResult({})}}>修改密码</button></div><div className="jx-security-row"><span>验证器</span><span>已绑定</span><button className="secondary" disabled={busy} onClick={/* 点击时，更新action为“totp-start”，更新结果。 */ ()=>{setAction('totp-start');setResult({})}}>更换验证器</button></div><div className="jx-security-row"><span>恢复码</span><span>{profile.recoveryRemaining?`剩余 ${profile.recoveryRemaining} 个`:'未生成'}</span><button className="secondary" disabled={busy} onClick={/* 点击时，更新action为“recovery”，更新结果。 */ ()=>{setAction('recovery');setResult({})}}>重新生成</button></div></section>
    {action&&<section className="jx-admin-panel"><h2>{titles[action]}</h2><form key={action} className="jx-security-form" onSubmit={/* 提取安全设置表单的校验凭据后发起对应操作。 */ event=>{event.preventDefault();const body=Object.fromEntries(new FormData(event.currentTarget));if(action==='password'&&body.newPassword!==body.confirmPassword){setError('两次新密码不一致');return}void submit(action,body)}}>
      {result.key&&<label>新验证器手动设置密钥<input readOnly value={result.key}/><small>基于时间、6位、30秒；输入新验证器验证码完成更换。</small></label>}
      <label>当前密码<input type="password" name="password" autoComplete="current-password" required maxLength={200}/></label><label>当前动态码或恢复码<input name="proof" type="password" autoComplete="off" required maxLength={64}/></label>
      {action==='password'&&<><label>新密码<input name="newPassword" type="password" minLength={14} maxLength={200} autoComplete="new-password" required/></label><label>确认新密码<input name="confirmPassword" type="password" minLength={14} maxLength={200} autoComplete="new-password" required/></label></>}
      {action==='email'&&<label>新邮箱<input name="email" type="email" maxLength={254} required autoComplete="email"/></label>}
      {action==='totp-finish'&&<label>新验证器验证码<input name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required/></label>}
      <div className="jx-account-actions"><button type="button" className="secondary" disabled={busy} onClick={/* 点击时，更新action为“”，更新结果。 */ ()=>{setAction('');setResult({})}}>取消</button><button disabled={busy}>{busy?'处理中…':'确认'}</button></div>
    </form></section>}
    <section className="jx-admin-panel"><div className="jx-admin-title"><h2>登录会话</h2><button className="secondary" disabled={busy} onClick={/* 点击时，提交当前安全操作并处理结果。 */ ()=>void submit('revoke-others',{})}>退出其他会话</button></div><div className="jx-admin-table"><table><thead><tr><th>设备</th><th>最近活动</th><th>状态</th><th>操作</th></tr></thead><tbody>{profile.sessions.map(/* 逐项列出已登录设备及最后活动时间，供识别和撤销。 */ s=><tr key={s.id}><td>{s.device}</td><td>{s.lastSeen?new Date(s.lastSeen).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'—'}</td><td>{s.current?'当前会话':'已登录'}</td><td>{s.current?'—':<button className="secondary" disabled={busy} onClick={/* 点击时，提交当前安全操作并处理结果。 */ ()=>void submit('revoke-session',{id:s.id})}>退出</button>}</td></tr>)}</tbody></table></div></section>
    </>}
  </>
}

/** 从邀请或重置链接进入相应账号操作。 */
export function AccountLink({token}:{token:string}) {
  const [purpose,setPurpose]=useState(''),[key,setKey]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[result,setResult]=useState<Result>({}),[done,setDone]=useState(false)
  useEffect(/* 同步组件与外部状态，调用站点业务接口并检查响应。 */ ()=>{let active=true;void api<{purpose:string}>('auth/link-info',{token}).then(/* 成功返回后，更新purpose。 */ r=>{if(active)setPurpose(r.purpose)}).catch(/* 将本次请求失败的原因展示给操作者。 */ e=>{if(active)setError(e.message)});return/* 链接或组件变化后忽略前一次令牌检查的异步结果。 */ ()=>{active=false}},[token])
  return <div className="jx-admin-login"><main className="jx-link-card"><a href="#/admin">JX TOOLS · 返回登录</a><h1>{purpose==='invite'?'激活管理账号':purpose==='reset'?'重置密码':'验证邮箱'}</h1>{error&&<p role="alert">{error}</p>}{result.recoveryCodes?<RecoveryCodes codes={result.recoveryCodes} onDone={/* 操作结束时，更新hash。 */ ()=>{window.location.hash='/admin'}}/>:done?<p role="status">{result.message||'已完成，请返回登录。'}</p>:purpose&&<form onSubmit={/* 按链接用途提交新密码、邮箱验证或二次验证信息。 */ event=>{event.preventDefault();const body=Object.fromEntries(new FormData(event.currentTarget));if(body.newPassword!==body.confirmPassword){setError('两次密码不一致');return}setBusy(true);setError('');void api<Result>('auth/link-complete',{...body,token}).then(/* 成功返回后，更新结果，更新done为真。 */ r=>{setResult(r);setDone(true)}).catch(/* 将本次请求失败的原因展示给操作者。 */ e=>setError(e.message)).finally(/* 请求结束后恢复表单可操作状态。 */ ()=>setBusy(false))}}>
    {['invite','reset'].includes(purpose)&&<><label>新密码<input name="newPassword" type="password" required minLength={14} maxLength={200} autoComplete="new-password"/></label><label>确认新密码<input name="confirmPassword" type="password" required minLength={14} maxLength={200} autoComplete="new-password"/></label></>}
    {purpose==='reset'&&<label>验证器动态码或恢复码<input type="password" name="proof" required autoComplete="off"/></label>}
    {purpose==='invite'&&<>{!key?<button type="button" className="secondary" disabled={busy} onClick={/* 凭邀请链接申请本次绑定验证器所需的密钥。 */ ()=>{setBusy(true);void api<{key:string}>('auth/invite-enrollment',{token}).then(/* 成功返回后，更新键。 */ r=>setKey(r.key)).catch(/* 将本次请求失败的原因展示给操作者。 */ e=>setError(e.message)).finally(/* 请求结束后恢复表单可操作状态。 */ ()=>setBusy(false))}}>设置验证器</button>:<label>验证器手动密钥<input value={key} readOnly/><small>在验证器中添加：基于时间、6位、30秒。</small></label>}<label>新验证器验证码<input name="code" required inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code"/></label></>}
    <button disabled={busy||(purpose==='invite'&&!key)}>{busy?'处理中…':'确认'}</button>
  </form>}</main></div>
}
