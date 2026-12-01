import { useEffect, useState } from 'react'
import { accountApi, type AccountUser } from './client'
import type { ChangeAccount } from './context'
import { AccountModal, CodeField, emptyProof, readyPassword, readyProof, useSubmit, validEmail } from './AccountFields'

type Props = { continuingFile?:string; mode: 'login' | 'logout'; user: AccountUser | null; close: () => void; change: ChangeAccount }
type Mode = 'code' | 'password' | 'reset'

/** 注册沿用首次邮箱验证；重置密码后须重新登录。 */
export function AccountDialog({ mode, user, close, change, continuingFile }: Props) {
  const [tab, setTab] = useState<Mode>('code'), [email, setEmail] = useState(''), [password, setPassword] = useState('')
  const [proof, setProof] = useState(emptyProof), [agreed, setAgreed] = useState(false), [version, setVersion] = useState('')
  const [recover, setRecover] = useState(false), [notice, setNotice] = useState('')
  const { busy, error, setError, run } = useSubmit()
  useEffect(() => {
    let active = true
    if (mode === 'login') accountApi.session().then(v => { if (active) setVersion(v.version) }).catch(() => { if (active) setError('账号服务暂时无法连接，请关闭后重试。') })
    return () => { active = false }
  }, [mode, setError])
  function choose(next: Mode) { setTab(next); setPassword(''); setProof(emptyProof); setError(''); setNotice(''); setRecover(false) }
  const ready = validEmail(email) && agreed && !!version && !busy
  const valid = ready && (tab === 'password' ? !!password : readyProof(proof) && (tab !== 'reset' || readyPassword(password)))
  async function submit() {
    if (!valid) return
    if (tab === 'reset') {
      await accountApi.reset(email, password, version, proof)
      if (user) await change(async () => (await accountApi.session()).user)
      else { choose('password'); setNotice('密码已重置，请使用新密码登录。') }
    } else if (tab === 'password') await change(async () => (await accountApi.passwordLogin(email, password, version)).user)
    else await change(async () => (await accountApi.verify(email, proof.code, proof.challenge, version, recover)).user)
  }
  const title = mode === 'logout' ? '退出当前账号' : tab === 'reset' ? '找回密码' : user ? '切换账号' : '登录 JX TOOLS'
  const guestLogin = mode === 'login' && !user && tab !== 'reset'
  const forgotPassword = tab === 'password' && <button type="button" className="jx-login-link" disabled={busy} onClick={() => choose('reset')}>忘记密码？</button>
  return <AccountModal title={title} close={close} busy={busy} className={guestLogin ? 'jx-login-dialog jx-guest-login' : mode === 'login' ? 'jx-login-dialog' : undefined}>
    {mode === 'logout' ? <><p>退出后将回到游客工作区。此账号已保存的项目可在下次登录时继续。</p>
      <div className="jx-account-actions"><button className="secondary" onClick={close} disabled={busy}>取消</button>
        <button disabled={busy} onClick={() => void run(() => change(async () => { await accountApi.logout(); return null }))}>退出账号</button></div></> :
      <form onSubmit={e => { e.preventDefault(); void run(submit) }}>
        {!guestLogin && continuingFile && tab !== 'reset' && <small>登录后将在此账号的本机工作区继续处理「{continuingFile}」。</small>}
        {tab !== 'reset' && <div className="jx-login-tabs">{(['code', 'password'] as const).map(t => <button key={t} type="button" aria-pressed={t === tab} disabled={busy} onClick={() => { if (t !== tab) choose(t) }}>{t === 'code' ? '验证码登录' : '密码登录'}</button>)}</div>}
        <div className="jx-login-field"><label htmlFor="login-email">邮箱</label>
          <input id="login-email" type="email" autoComplete="username" maxLength={254} required placeholder="输入邮箱地址" value={email} disabled={busy}
            aria-describedby={tab === 'code' ? 'create-note' : undefined}
            onChange={e => { setEmail(e.target.value); setProof(emptyProof); setRecover(false); setError('') }} />
          {tab === 'code' && <small id="create-note">未注册的邮箱验证通过后将自动创建账号。</small>}
        </div>
        {tab !== 'password' && <div className="jx-login-field">
          <CodeField key={tab + email} purpose={tab === 'reset' ? 'reset' : 'login'} email={email} version={version} enabled={ready} busy={busy} label={tab === 'reset' ? '重置密码专用验证码' : '验证码'} proof={proof} onChange={setProof} />
        </div>}
        {tab !== 'code' && <div className="jx-login-field">
          <div className="jx-login-field-head"><label htmlFor="login-password">{tab === 'reset' ? '新密码' : '密码'}</label>
          {!guestLogin && forgotPassword}</div>
          <input id="login-password" type="password" autoComplete={tab === 'reset' ? 'new-password' : 'current-password'} value={password} disabled={busy} placeholder={tab === 'reset' ? '15 至 128 个字符' : '输入密码'} onChange={e => setPassword(e.target.value)} />
          {guestLogin && forgotPassword}
        </div>}
        <div className="jx-account-consent"><input id="jx-consent" type="checkbox" checked={agreed} disabled={busy} onChange={e => setAgreed(e.target.checked)} /><span><label htmlFor="jx-consent">我同意</label><a href="/api/account/terms" target="_blank" rel="noopener">《用户服务协议》</a>，并已阅读<a href="/api/account/privacy" target="_blank" rel="noopener">《隐私政策》</a></span></div>
        {tab === 'code' && (recover || error.includes('三台')) && <label className="jx-option"><input type="checkbox" checked={recover} onChange={e => setRecover(e.target.checked)} />退出其他设备后登录</label>}
        {notice && <p role="status">{notice}</p>}
        <div className="jx-login-submit">
          <button className="jx-primary-login" data-action={!user && tab !== 'reset' ? 'login' : undefined} type="submit" disabled={!valid}>{tab === 'reset' ? '重置密码' : user ? '保存并切换' : '登录'}</button>
          <button className="jx-guest-link" type="button" disabled={busy} onClick={() => tab === 'reset' ? choose('password') : close()}>{tab === 'reset' ? '返回登录' : user ? '取消' : '继续以游客使用'}</button>
        </div>
      </form>}
    {error && <p role="alert" className="jx-account-error">{error}</p>}
  </AccountModal>
}
