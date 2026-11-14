import { useEffect, useMemo, useRef, useState } from 'react'
import type { AttendanceSource, AttendanceWorkspace, DayResult } from '../domain/attendance-workbench/types'
import { changePunchSelection } from '../domain/attendance-workbench/punch-selection'
import { calculateWorkbench } from '../domain/attendance-workbench/calculate'
import { hours, showTime } from '../domain/attendance-workbench/time'
import './punch-selection.css'
import { RestDayPunchDialog } from './RestDayPunchDialog'
import { isRestDate } from '../domain/attendance-workbench/calendar'

export type PunchSelectionProps = {
  source: AttendanceSource
  workspace: AttendanceWorkspace
  day: DayResult
  month: string
  node: number
  busy: boolean
  onChange: (w: AttendanceWorkspace) => Promise<void>
  onClose: () => void
}
export function PunchSelectionDialog(props: PunchSelectionProps) {
  return props.day.rest && isRestDate(props.day.date, props.workspace.rules)
    ? <RestDayPunchDialog {...props} /> : <ExistingPunchSelectionDialog {...props} />
}
function ExistingPunchSelectionDialog({ source, workspace, day, month, node, busy, onChange, onClose }: PunchSelectionProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const saving = useRef(false)
  const initial = useRef(workspace)
  const [selected, setSelected] = useState(day.selected[node]?.id ?? '')
  const [reason, setReason] = useState('')
  const [automatic, setAutomatic] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const changed = initial.current !== workspace
  const employee = source.employees.find((e) => e.id === day.employee)
  const stamp = (value: number) => showTime(value).replace(/:00$/, '')
  const label = node === 0 || node === 2 ? '上班卡' : '下班卡'
  const hasOverride = (workspace.punchOverrides ?? []).some((p) =>
    p.employee === day.employee && p.date === day.date && (p.node === node || p.mode !== workspace.rules.mode))
  const preview = useMemo(() => {
    if (!automatic && !selected) return { error: '请选择当天采用的卡点。' }
    try {
      const next = changePunchSelection(source, month, workspace, day.employee, day.date,
        node, automatic ? null : selected, '预览选卡')
      return { day: calculateWorkbench(source, month, next).find((d) => d.employee === day.employee && d.date === day.date)! }
    } catch (cause) { return { error: cause instanceof Error ? cause.message : '无法预览' } }
  }, [source, month, workspace, day.employee, day.date, node, automatic, selected])
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => { el?.close() }
  }, [])
  async function save() {
    if (saving.current || busy || changed) return
    try {
      const next = changePunchSelection(source, month, workspace, day.employee, day.date,
        node, automatic ? null : selected, reason)
      saving.current = true
      setPending(true)
      setError('')
      await onChange(next)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，填写内容已保留。')
    } finally { saving.current = false; setPending(false) }
  }
  return (
    <dialog ref={dialog} className="attendance-punch-dialog" role="dialog" aria-labelledby="punch-dialog-title"
      onClose={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}
      onCancel={(e) => { e.preventDefault(); e.stopPropagation(); if (!saving.current) onClose() }}>
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <header><h2 id="punch-dialog-title">修改当天取卡</h2>
          <button type="button" className="secondary" aria-label="关闭当天取卡" disabled={pending} onClick={onClose}>×</button>
        </header>
        <p className="punch-person">{employee?.name ?? day.employee} · {day.date}</p>
        <fieldset disabled={pending || busy || changed}>
          <legend>{label}</legend>
          <div className="punch-options">
            {day.punches.map((p) => <label key={p.id} className={!automatic && selected === p.id ? 'chosen' : ''}>
              <input type="radio" name="day-punch" value={p.id} checked={!automatic && selected === p.id}
                onChange={() => { setSelected(p.id); setAutomatic(false); setError('') }} />
              <span>{stamp(p.seconds)}</span><span>{p.manual ? '人工补卡' : '原始打卡'}</span>
              <small title={p.raw}>{p.cell}</small>
            </label>)}
            {!day.punches.length && <p>当天没有打卡记录，请先补卡。</p>}
          </div>
          {automatic && <p className="punch-auto">恢复该节点的自动取卡</p>}
          {preview.day && <div className="punch-comparison">
            <div><span>采用卡点</span><span>{day.selected[node] ? stamp(day.selected[node]!.seconds) : '—'}</span><span>→</span><strong>{preview.day.selected[node] ? stamp(preview.day.selected[node]!.seconds) : '—'}</strong></div>
            <div><span>打卡工时</span><span>{hours(day.workedSeconds)}h</span><span>→</span><strong>{hours(preview.day.workedSeconds)}h</strong></div>
          </div>}
          {preview.day && <p className="punch-outcome">{preview.day.pending
            ? preview.day.issues.join('；')
            : preview.day.earlySeconds ? `早退 ${hours(preview.day.earlySeconds)}h`
              : day.notes.some((n) => n.type === '休息日确认') ? '按已确认休息安排计算，不计早退。' : '按采用卡点重新计算。'}</p>}
          <label className="punch-reason">核实依据
            <textarea required maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </fieldset>
        {(error || preview.error || changed) && <p role="alert">{changed ? '记录已更新，请关闭后重新选择。' : error || preview.error}</p>}
        <footer>
          <button type="button" className="punch-auto-button" disabled={!hasOverride || pending || busy || changed}
            onClick={() => { setAutomatic(true); setError('') }}>恢复自动取卡</button>
          <button type="button" className="secondary" disabled={pending} onClick={onClose}>取消</button>
          <button type="submit" disabled={pending || busy || changed || !!preview.error}>{pending ? '保存中…' : '保存并重新计算'}</button>
        </footer>
      </form>
    </dialog>
  )
}
