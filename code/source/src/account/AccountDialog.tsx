import { useEffect, useRef, useState } from 'react'
import { accountApi, type AccountUser } from './client'

type Props = {
  mode: 'login' | 'logout'; user: AccountUser | null; close: () => void
  change: (operation: () => Promise<AccountUser | null>) => Promise<void>
}
/** 原生弹窗限定键盘焦点，并在关闭时把焦点还给导航入口。 */
export function AccountDialog({ mode, user, close, change }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [email,setEmail] = useState(''), [code,setCode] = useState(''), [agreed,setAgreed] = useState(false)
  const [challenge,setChallenge] = useState(''), [version,setVersion] = useState(''), [error,setError] = useState('')
  const [busy,setBusy] = useState(false), [wait,setWait] = useState(0)
  const inFlight = useRef(false)
  useEffect(() => {
    const el = ref.current
    el?.showModal()
    let active = true
    if (mode === 'login') accountApi.session().then(data => { if (active) setVersion(data.version) }).catch(() => {
      if (active) setError('账号服务暂时无法连接，请关闭后重试。')
    })
    return () => { active = false; el?.close() }
  }, [mode])
  useEffect(() => {
    if (!wait) return
    const timer = setTimeout(() => setWait(wait - 1),1000)
    return () => clearTimeout(timer)
  }, [wait])
  /** 同一表单仅执行一个请求，错误时保留用户输入。 */
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setError('')
    try { await action() }
    catch (e) { setError(e instanceof Error ? e.message : '操作失败，请重试。') }
    finally { inFlight.current = false; setBusy(false) }
  }
  const ready = agreed && !!version && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email.trim()) && !busy
  return <dialog ref={ref} className="jx-account-dialog" aria-labelledby="jx-account-title" onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <div className="jx-account-heading"><h2 id="jx-account-title">{mode === 'logout' ? '退出当前账号' : user ? '切换账号' : '登录 JX TOOLS'}</h2>
      <button type="button" className="secondary" aria-label="关闭" disabled={busy} onClick={close}>×</button></div>
    {mode === 'logout' ? <>
      <p>退出后将回到游客工作区。此账号已保存的项目可在下次登录时继续。</p>
      <div className="jx-account-actions"><button className="secondary" disabled={busy} onClick={close}>取消</button>
        <button disabled={busy} onClick={() => void run(() => change(async () => { await accountApi.logout(); return null }))}>退出账号</button></div>
    </> : <form onSubmit={e => { e.preventDefault(); if (ready && challenge && /^\d{6}$/.test(code)) void run(() => change(async () => (await accountApi.verify(email,code,challenge,version)).user)) }}>
      <label>邮箱<input type="email" autoComplete="email" required maxLength={254} disabled={busy} value={email} onChange={e => { setEmail(e.target.value); setChallenge(''); setCode(''); setError('') }} /></label>
      <label htmlFor="jx-otp">验证码</label><div className="jx-code-row">
        <input id="jx-otp" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} disabled={busy} onChange={e => setCode(e.target.value)} />
        <button type="button" className="secondary" disabled={!ready || wait > 0} onClick={() => void run(async () => {
          const result = await accountApi.send(email,version); setChallenge(result.challenge); setCode(''); setWait(60)
        })}>{wait ? wait + ' 秒后重发' : '获取验证码'}</button></div>
      {challenge && <p role="status">验证码已发送至 {email.trim()}，10 分钟内有效。</p>}
      <p>{user ? '切换后可在原账号继续已保存的项目。' : '游客项目保留在此浏览器。'}</p>
      <div className="jx-account-consent"><input type="checkbox" id="jx-consent" checked={agreed} disabled={busy} onChange={e => setAgreed(e.target.checked)} />
        <span><label htmlFor="jx-consent">我同意</label><a href="/api/account/terms" target="_blank" rel="noopener">《用户服务协议》</a>，并已阅读<a href="/api/account/privacy" target="_blank" rel="noopener">《隐私政策》</a></span></div>
      <div className="jx-account-actions"><button type="button" className="secondary" disabled={busy} onClick={close}>{user ? '取消' : '继续以游客使用'}</button>
        <button disabled={!ready || !challenge || !/^\d{6}$/.test(code)}>{user ? '保存并切换' : '登录'}</button></div>
    </form>}
    {error && <p className="jx-account-error" role="alert">{error}</p>}
  </dialog>
}
