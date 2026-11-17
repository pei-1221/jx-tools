import { useState } from 'react'
import { moduleNames } from '../operations/client'

type Props = {
  account: Record<string, string | number | boolean | string[]>
  enrollment?: { hex: string; key: string }
  busy: boolean
  onCancel: () => void
  onSave: (body: unknown) => void
}

export function AccountForm({ account, enrollment, busy, onCancel, onSave }: Props) {
  const [role, setRole] = useState(String(account.role))
  const [enabled, setEnabled] = useState(!account.disabled)
  const [showPassword, setShowPassword] = useState(false)
  return <form className="jx-account-form" onSubmit={event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    onSave({ id: account.id || undefined, name: form.get('name'), role: form.get('role'), modules: form.getAll('modules'), disabled: !enabled, password: form.get('password'), totp: form.get('totp'), verify: form.get('verify') })
  }}>
    <section>
      <h3>账号信息</h3>
      <div className="jx-account-grid">
        <label>账号<input name="name" defaultValue={String(account.name)} readOnly={!!account.id} required pattern="[a-zA-Z0-9@._\-]{3,80}" autoComplete="off" /></label>
        <label>角色<select name="role" value={role} onChange={event => setRole(event.target.value)}><option value="operator">运营客服</option><option value="viewer">只读</option></select><small>{role === 'operator' ? '查看并处理授权模块的问题' : '仅查看授权模块的数据和记录'}</small></label>
      </div>
    </section>
    <section>
      <fieldset><legend>使用权限</legend><div className="jx-account-modules">{Object.entries(moduleNames).map(([id, name]) => <label key={id}><input type="checkbox" name="modules" value={id} defaultChecked={(account.modules as string[]).includes(id)} />{name}</label>)}</div></fieldset>
      <h3>账号状态</h3>
      <label className="jx-admin-switch"><input type="checkbox" role="switch" aria-label="启用账号" checked={enabled} onChange={event => setEnabled(event.target.checked)} /><span aria-hidden="true" />{enabled ? '启用' : '停用'}</label>
    </section>
    {!account.id && <section>
      <h3>登录安全</h3>
      <label htmlFor="jx-initial-password">初始密码</label>
      <div className="jx-account-password"><input id="jx-initial-password" type={showPassword ? 'text' : 'password'} name="password" minLength={14} required autoComplete="new-password" placeholder="至少14位" /><button type="button" className="secondary" aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? '隐藏' : '显示'}</button></div>
      <input name="totp" type="hidden" value={enrollment?.hex ?? ''} />
      <details className="jx-account-enrollment"><summary>设置验证器</summary><label>手动设置密钥<input readOnly value={enrollment?.key ?? ''} /></label><p className="jx-admin-muted">使用者在验证器中添加此密钥，选择基于时间、6位、30秒。通过安全渠道交付；保存后不再显示密钥。</p></details>
    </section>}
    <footer>
      <label>管理员验证码<input name="verify" inputMode="numeric" pattern="[0-9]{6}" required autoComplete="one-time-code" placeholder="您的6位验证码" /></label>
      <div className="jx-account-actions"><button type="button" className="secondary" disabled={busy} onClick={onCancel}>取消</button><button disabled={busy}>{busy ? '保存中…' : '保存'}</button></div>
    </footer>
  </form>
}
