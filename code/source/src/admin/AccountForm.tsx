import { useState } from 'react'
import { moduleNames } from '../operations/client'

type Props = {
  account: Record<string, string | number | boolean | string[]>
  enrollment?: { hex: string; key: string }
  busy: boolean
  onCancel: () => void
  onSave: (body: unknown) => void
}

/** 编辑账号角色、模块授权及账号启用状态。 */
export function AccountForm({ account, busy, onCancel, onSave }: Props) {
  const [role, setRole] = useState(String(account.role))
  const [enabled, setEnabled] = useState(!account.disabled)
  if(account.recover)return <form className="jx-security-form" onSubmit={/* 提交安全操作所需的表单字段，并阻止浏览器整页跳转。 */ event=>{event.preventDefault();onSave({...Object.fromEntries(new FormData(event.currentTarget)),id:account.id})}}>
    <label>账号<input readOnly value={String(account.name)}/></label><label>核实后的接收邮箱<input name="email" type="email" required maxLength={254}/></label>
    <label>您的密码<input name="password" type="password" required autoComplete="current-password"/></label><label>您的动态码或恢复码<input name="proof" type="password" required autoComplete="off"/></label>
    <label>身份核实依据与恢复原因<input name="reason" required minLength={4} maxLength={500}/></label>
    <p>原会话与恢复凭据将失效，使用者通过邀请重新设置。</p>
    <div className="jx-account-actions"><button type="button" className="secondary" disabled={busy} onClick={onCancel}>取消</button><button disabled={busy}>发送恢复邀请</button></div>
  </form>
  return <form className="jx-account-form" onSubmit={/* 收集账号基本信息、角色和勾选的模块范围后提交。 */ event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    onSave({ id: account.id || undefined, name: form.get('name'), role: form.get('role'), modules: form.getAll('modules'), disabled: !enabled, password: form.get('password'), email:form.get('email'), proof:form.get('proof'), verify: form.get('verify') })
  }}>
    <section>
      <h3>账号信息</h3>
      <div className="jx-account-grid">
        <label>账号<input name="name" defaultValue={String(account.name)} readOnly={!!account.id} required pattern="[a-zA-Z0-9@._\-]{3,80}" autoComplete="off" /></label>
        <label>角色<select name="role" value={role} onChange={/* 输入或选择改变时，更新角色。 */ event => setRole(event.target.value)}><option value="operator">运营客服</option><option value="viewer">只读</option></select><small>{role === 'operator' ? '查看并处理授权模块的问题' : '仅查看授权模块的数据和记录'}</small></label>
      </div>
    </section>
    <section>
      <fieldset><legend>使用权限</legend><div className="jx-account-modules">{Object.entries(moduleNames).map(/* 为每个可选模块显示权限复选项并绑定模块标识。 */ ([id, name]) => <label key={id}><input type="checkbox" name="modules" value={id} defaultChecked={(account.modules as string[]).includes(id)} />{name}</label>)}</div></fieldset>
      {!!account.id&&<><h3>账号状态</h3>
      <label className="jx-admin-switch"><input type="checkbox" role="switch" aria-label="启用账号" checked={enabled} onChange={/* 输入或选择改变时，更新enabled。 */ event => setEnabled(event.target.checked)} /><span aria-hidden="true" />{enabled ? '启用' : '停用'}</label></>}
    </section>
    {!account.id && <section>
      <h3>发送邀请</h3>
      <label>接收邮箱<input name="email" type="email" required maxLength={254} autoComplete="email"/></label>
      <p className="jx-admin-muted">使用者通过邮件自行设置密码和验证器。</p>
      <label>您的密码<input name="password" type="password" required autoComplete="current-password"/></label>
    </section>}
    <footer>
      <label>{account.id?'管理员验证码':'您的动态码或恢复码'}<input name={account.id?'verify':'proof'} type="password" required autoComplete="off" /></label>
      <div className="jx-account-actions"><button type="button" className="secondary" disabled={busy} onClick={onCancel}>取消</button><button disabled={busy}>{busy ? '保存中…' : '保存'}</button></div>
    </footer>
  </form>
}
