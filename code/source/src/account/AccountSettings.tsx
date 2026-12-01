import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAccount, type AccountContextValue } from './context'
import { accountApi, type AccountUser } from './client'
import { AccountModal, CodeField, emptyProof, readyPassword, readyProof, useSubmit, validEmail } from './AccountFields'

type Action = 'set' | 'change' | 'email' | 'delete' | 'devices'
const titles = { set: '设置密码', change: '修改密码', email: '更换邮箱', delete: '注销账号', devices: '退出其他设备' }

/** 账号设置只对经过后端确认的账号显示。 */
export function AccountSettings() {
  const context = useAccount(), user = context.user
  const [action, setAction] = useState<Action | null>(null)
  if (!user) return <Navigate to="/" replace />
  const row = (title: string, note: string, label: string, open: () => void, danger = false) => <div className="jx-settings-row"><div><h3>{title}</h3><p>{note}</p></div>
    <button className={'secondary' + (danger ? ' jx-danger-link' : '')} onClick={open}>{label}</button></div>
  return <div className="jx-settings"><h1>账号设置</h1>
    <section><h2>登录方式</h2>
      {row('绑定邮箱', user.label, '更换邮箱', () => setAction('email'))}
      {row('登录密码', user.hasPassword ? '已设置，也可使用邮箱验证码登录' : '未设置，可使用邮箱验证码登录', user.hasPassword ? '修改密码' : '设置密码', () => setAction(user.hasPassword ? 'change' : 'set'))}</section>
    <section><h2>登录设备</h2>{row('当前设备', '正在使用此浏览器', '退出登录', context.logout)}
      {user.devices > 1 ? row('其他设备', '另有 ' + (user.devices - 1) + ' 个登录会话', '退出其他设备', () => setAction('devices')) : <div className="jx-settings-row"><div><h3>其他设备</h3><p>暂无其他登录会话</p></div></div>}</section>
    <section>{row('注销账号', '永久关闭此账号，同时退出所有设备。', '注销账号', () => setAction('delete'), true)}</section>
    {action && <SecurityDialog key={action} action={action} user={user} change={context.change} close={() => setAction(null)} />}
  </div>
}

/** 密码、换绑和注销分别提交对应的凭据，云端变更确认后再切换本机分区。 */
export function SecurityDialog({ action, user, change, close }: { action: Action; user: AccountUser; change: AccountContextValue['change']; close: () => void }) {
  const [version, setVersion] = useState(''), [email, setEmail] = useState(''), [current, setCurrent] = useState(''), [password, setPassword] = useState('')
  const [proof, setProof] = useState(emptyProof), [oldProof, setOldProof] = useState(emptyProof), [clear, setClear] = useState(false)
  const { busy, error, setError, run } = useSubmit()
  useEffect(() => {
    let active = true
    accountApi.session().then(s => { if (!active) return; if (s.user?.id === user.id) setVersion(s.version); else setError('登录已失效，请重新打开工作台。') }).catch(() => { if (active) setError('暂时无法连接账号服务。') })
    return () => { active = false }
  }, [user.id, setError])
  const ready = {
    set: readyPassword(password) && readyProof(proof),
    change: !!current && readyPassword(password),
    email: validEmail(email) && readyProof(proof) && readyProof(oldProof),
    delete: readyProof(proof), devices: true,
  }[action] && !!version && !busy
  async function apply() {
    if (!ready) return
    switch (action) {
      case 'set': return change(async () => (await accountApi.setPassword(password, version, proof)).user)
      case 'change': return change(async () => (await accountApi.changePassword(current, password)).user)
      case 'email': return change(async () => (await accountApi.changeEmail(email, oldProof, proof)).user)
      case 'devices': return change(async () => (await accountApi.revokeOthers()).user)
      case 'delete': return change(async () => { await accountApi.erase(proof); return null }, clear)
    }
  }
  return <AccountModal title={titles[action]} busy={busy} close={close}><form onSubmit={e => { e.preventDefault(); void run(apply) }}>
    {action === 'devices' && <p>将退出此账号在其他浏览器或设备上的登录，保留当前登录。</p>}
    {action === 'delete' && <><p>注销将删除云端账号资料并退出所有设备。原账号无法恢复。</p>
      <div className="jx-local-choice"><label className="jx-option"><input type="checkbox" checked={clear} onChange={e => setClear(e.target.checked)} />同时清除此浏览器中本账号的项目</label><p>如需保留项目，请先返回工作台导出备份。已下载的文件由你保管。</p></div></>}
    {action === 'change' && <label>当前密码<input type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} disabled={busy} /></label>}
    {(action === 'change' || action === 'set') && <label>新密码<input type="password" autoComplete="new-password" value={password} placeholder="15 至 128 个字符" onChange={e => setPassword(e.target.value)} disabled={busy} /></label>}
    {action === 'email' && <><label>新邮箱<input type="email" autoComplete="email" maxLength={254} value={email} disabled={busy} onChange={e => { setEmail(e.target.value); setProof(emptyProof); setOldProof(emptyProof) }} /></label>
      <CodeField key={'old:' + email} purpose="email-old" email={email} label={'原邮箱验证码（' + user.label + '）'} version={version} enabled={!!version && validEmail(email)} busy={busy} proof={oldProof} onChange={setOldProof} />
      <CodeField key={'new:' + email} purpose="email-new" email={email} label="新邮箱验证码" version={version} enabled={!!version && validEmail(email)} busy={busy} proof={proof} onChange={setProof} />
      <p>若已无法使用原邮箱，请通过《隐私政策》中的受理邮箱联系运营者。</p></>}
    {(action === 'delete' || action === 'set') && <CodeField email="" purpose={action === 'delete' ? 'delete' : 'set-password'} label={'邮箱验证码（' + user.label + '）'} version={version} enabled={!!version} busy={busy} proof={proof} onChange={setProof} />}
    {action === 'change' && <p>修改成功后，其他设备需要重新登录。</p>}
    {error && <p role="alert" className="jx-account-error">{error}</p>}
    <div className="jx-account-actions"><button type="button" className="secondary" disabled={busy} onClick={close}>取消</button>
      <button className={action === 'delete' ? 'jx-erase-button' : ''} disabled={!ready}>{action === 'delete' ? '确认注销' : action === 'devices' ? '确认退出' : '保存'}</button></div>
  </form></AccountModal>
}
