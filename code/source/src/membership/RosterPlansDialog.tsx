import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { confirmAttendanceAction } from '../attendance/attendanceWindows'
import { templateRoster, type Roster, type ShiftGroup } from '../domain/attendance-workbench/roster'
import type { Employee } from '../domain/attendance-workbench/types'
import { RosterDialog } from './RosterDialog'
import { PlanRuleTable } from './RosterRuleList'
import './roster-plans.css'

type Props = {
  saved: Record<string, Roster | ShiftGroup[]>
  current: Roster
  employees: Employee[]
  activeName?: string
  close: () => void
  onApply: (name: string) => Promise<void>
  onSave: (name: string, overwrite: boolean) => Promise<void>
  onDelete: (name: string) => Promise<void>
}

function readTemplate(value: Roster | ShiftGroup[]) {
  try {
    const plan = templateRoster(value)
    return { plan, count: plan.groups.length + plan.adjustments.length, error: '' }
  } catch (error) {
    return { plan: null, count: 0, error: error instanceof Error ? error.message : '排班规则格式无效。' }
  }
}

function navigateButtons(event: KeyboardEvent<HTMLElement>, previous: string, next: string) {
  if (![previous, next, 'Home', 'End'].includes(event.key)) return
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  const index = items.indexOf(event.target as HTMLButtonElement)
  if (index < 0) return
  event.preventDefault()
  const last = items.length - 1
  const destination = event.key === 'Home' ? 0 : event.key === 'End' ? last
    : (index + (event.key === next ? 1 : last)) % items.length
  items[destination].click()
  items[destination].focus()
}

export function RosterPlansDialog({ saved, current, employees, activeName, close, onApply, onSave, onDelete }: Props) {
  const id = useId()
  const [tab, setTab] = useState<'apply' | 'save'>('apply')
  const [choice, setChoice] = useState(activeName ?? '')
  const [draftName, setDraftName] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const applyTab = useRef<HTMLButtonElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const entries = useMemo(() => Object.entries(saved).map(([name, value]) => ({ name, ...readTemplate(value) })), [saved])
  const selected = entries.find(entry => entry.name === choice) ?? entries[0]
  const reusable = useMemo(() => readTemplate(current), [current])
  const excluded = current.adjustments.filter(rule => rule.period === 'date').length + (current.transfers?.length ?? 0)

  function changeTab(next: typeof tab) {
    setTab(next)
    setError('')
    setStatus('')
  }
  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setStatus('')
    try { await action() }
    catch (cause) { setError(cause instanceof Error ? cause.message : '排班方案操作失败，请重试。') }
    finally { lock.current = false; setBusy(false) }
  }
  async function saveNew() {
    const name = draftName.trim()
    if (!name || entries.some(entry => entry.name === name)) {
      setError(name ? '已有同名方案，请换一个名称。' : '请填写方案名称。')
      nameField.current?.focus()
      return
    }
    await onSave(name, false)
    setChoice(name)
    setDraftName('')
    setTab('apply')
    setStatus('已保存方案「' + name + '」。')
    // 操作完成后按钮恢复可用，焦点回到新方案所在的标签。
    requestAnimationFrame(() => applyTab.current?.focus())
  }
  async function manage(overwrite: boolean) {
    if (!selected) return
    const name = selected.name
    const confirmed = await confirmAttendanceAction(
      overwrite ? '用当前可保存的规则替换「' + name + '」中的规则？' : '删除已保存的方案「' + name + '」？本月排班保留。',
      overwrite ? '更新已有方案' : '删除排班方案', overwrite ? '确认更新' : '确认删除'
    )
    if (!confirmed) return
    if (overwrite) await onSave(name, true)
    else await onDelete(name)
    setStatus((overwrite ? '已更新' : '已删除') + '方案「' + name + '」。')
    requestAnimationFrame(() => applyTab.current?.focus())
  }
  return <RosterDialog title="排班方案" className="roster-plans" busy={busy} close={close}>
    <div className="rp-body">
      <div className="rp-tabs" role="tablist" aria-label="方案操作" onKeyDown={e => navigateButtons(e, 'ArrowLeft', 'ArrowRight')}>
        {(['apply', 'save'] as const).map(key => <button type="button" key={key} role="tab" id={id + '-tab-' + key}
          ref={key === 'apply' ? applyTab : undefined} data-roster-focus={key === 'apply' || undefined}
          aria-selected={tab === key} aria-controls={id + '-pane-' + key} tabIndex={tab === key ? 0 : -1}
          disabled={busy} onClick={() => changeTab(key)}>{key === 'apply' ? '套用已有方案' : '保存当前规则'}</button>)}
      </div>
      <section role="tabpanel" id={id + '-pane-apply'} aria-labelledby={id + '-tab-apply'} hidden={tab !== 'apply'}>
        {selected ? <>
          <div className="rp-split">
            <nav className="rp-list" aria-label="已保存方案" onKeyDown={e => navigateButtons(e, 'ArrowUp', 'ArrowDown')}>
              <h3>已保存方案</h3>
              {entries.map(entry => <button type="button" key={entry.name} aria-pressed={entry.name === selected.name}
                disabled={busy} onClick={() => { setChoice(entry.name); setStatus(''); setError('') }}>
                <span>{entry.name}</span><small>{entry.plan ? entry.count + ' 条规则' : '无法读取'}</small>
              </button>)}
            </nav>
            <section className="rp-detail" aria-labelledby={id + '-selected'}>
              <h3 id={id + '-selected'}>{selected.name}</h3>
              {selected.plan ? <PlanRuleTable plan={selected.plan} employees={employees} /> : <p role="alert">{selected.error}</p>}
            </section>
          </div>
          <p className="rp-impact">套用后替换可复用规则，本月的指定日期和调班保留。</p>
          <details className="rp-manage" key={selected.name}>
            <summary>管理所选方案</summary>
            <button type="button" className="text" disabled={busy || !reusable.count} onClick={() => void run(() => manage(true))}>用当前规则更新方案</button>
            <button type="button" className="text" disabled={busy} onClick={() => void run(() => manage(false))}>删除方案</button>
          </details>
        </> : <div className="rp-empty"><h3>暂无已保存的方案</h3>
          <p>在“保存当前规则”中保存方案后，可在这里套用。</p></div>}
      </section>
      <section role="tabpanel" id={id + '-pane-save'} aria-labelledby={id + '-tab-save'} hidden={tab !== 'save'}>
        <form id={id + '-form'} className="rp-save" onSubmit={event => { event.preventDefault(); if (reusable.count) void run(saveNew) }}>
          <label htmlFor={id + '-name'}>方案名称</label>
          <input id={id + '-name'} ref={nameField} type="text" maxLength={50} placeholder="填写方案名称" value={draftName}
            disabled={busy} onChange={event => { setDraftName(event.target.value); setError('') }} />
          <div className="rp-detail-heading"><h3>可保存的规则</h3><small>{reusable.count} 条规则</small></div>
          {reusable.plan ? <PlanRuleTable plan={reusable.plan} employees={employees} /> : <p role="alert">{reusable.error}</p>}
          <p className="rp-impact">本月 {excluded} 条指定日期或调班安排不随方案保存。</p>
        </form>
      </section>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
    </div>
    <footer className="rp-footer">
      <button type="button" className="secondary" disabled={busy} onClick={close}>取消</button>
      {tab === 'save' ? <button type="submit" form={id + '-form'} disabled={busy || !reusable.count}>保存方案</button>
        : <button type="button" disabled={busy || !selected?.count} onClick={() => void run(async () => {
          if (selected) { await onApply(selected.name); close() }
        })}>套用到本月</button>}
    </footer>
  </RosterDialog>
}
