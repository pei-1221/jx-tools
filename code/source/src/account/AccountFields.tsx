import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { accountApi, type Proof, type Purpose } from './client'

export const emptyProof = { code: '', challenge: '' }
export const validEmail = (email: string) => /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email.trim())
export const readyProof = (p: Proof) => !!p.challenge && /^\d{6}$/.test(p.code)
export const readyPassword = (value: string) => Array.from(value).length >= 15 && Array.from(value).length <= 128

/** 原生对话框管理键盘焦点，提交期间禁止关闭。 */
export function AccountModal({ title, close, busy, children, className }: { className?: string; title: string; close: () => void; busy: boolean; children: ReactNode }) {
  const id = useId(), ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const el = ref.current; el?.showModal(); return () => el?.close() }, [])
  return <dialog ref={ref} className={className ? 'jx-account-dialog ' + className : 'jx-account-dialog'} aria-labelledby={id} onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <div className="jx-account-heading"><h2 id={id}>{title}</h2><button type="button" className="secondary jx-account-close" aria-label="关闭" disabled={busy} onClick={close}>×</button></div>{children}
  </dialog>
}

/** 阻止同一表单重复提交，保留错误供用户修正。 */
export function useSubmit() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), pending = useRef(false)
  async function run(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true; setBusy(true); setError('')
    try { await action() } catch (e) { setError(e instanceof Error ? e.message : '操作失败，请重试。') }
    finally { pending.current = false; setBusy(false) }
  }
  return { busy, error, setError, run }
}

/** 目的、邮箱或版本改变后应重置组件及父表单的证明。 */
export function CodeField({ purpose, email, version, label, enabled, proof, onChange, busy }: {
  purpose: Purpose; email: string; version: string; label: string; enabled: boolean; proof: Proof; onChange: (proof: Proof) => void; busy: boolean
}) {
  const id = useId(), [until, setUntil] = useState(0), [clock, setClock] = useState(Date.now), submit = useSubmit()
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const wait = Math.max(0, Math.ceil((until - clock) / 1000))
  useEffect(() => { if (!wait) return; const t = setTimeout(() => setClock(Date.now()), 1000); return () => clearTimeout(t) }, [wait])
  return <><label htmlFor={id}>{label}</label><div className="jx-code-row"><input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={proof.code} disabled={busy}
    placeholder="输入 6 位验证码" onChange={e => onChange({ ...proof, code: e.target.value })} />
    <button type="button" className="secondary" disabled={!enabled || busy || submit.busy || wait > 0} onClick={() => void submit.run(async () => {
      const result = await accountApi.send(email, version, purpose)
      if (active.current) { onChange({ challenge: result.challenge, code: '' }); const now = Date.now(); setClock(now); setUntil(now + 60_000) }
    })}>{wait ? wait + ' 秒后重发' : '获取验证码'}</button></div>
    {submit.error && <p className="jx-account-error" role="alert">{submit.error}</p>}
    {proof.challenge && <p role="status">验证码已发送，10 分钟内有效。</p>}</>
}
