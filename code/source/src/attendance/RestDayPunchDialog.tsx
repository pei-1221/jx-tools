import { useEffect, useMemo, useRef, useState } from 'react'
import type { PunchSelectionProps } from './PunchSelectionDialog'
import { confirmAttendancePunches } from '../domain/attendance-workbench/attendance-confirmation'
import { calculateWorkbench } from '../domain/attendance-workbench/calculate'
import { hours, showTime } from '../domain/attendance-workbench/time'

export function RestDayPunchDialog({ source, workspace, day, month, busy, onChange, onClose }: PunchSelectionProps) {
  const dialog = useRef<HTMLDialogElement>(null), initial = useRef(workspace), saving = useRef(false)
  const [confirmed, setConfirmed] = useState(false), [choices, setChoices] = useState<Record<number, string>>({})
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [pending, setPending] = useState(false)
  const changed = initial.current !== workspace
  const nodes = workspace.rules.mode === 'two' ? [0, 3] : [0, 1, 2, 3]
  const labels = workspace.rules.mode === 'two' ? ['上班卡', '下班卡'] : ['上午上班', '上午下班', '下午上班', '下午下班']
  const employee = source.employees.find(e => e.id === day.employee)
  const preview = useMemo(() => {
    if (!confirmed) return {}
    try {
      const next = confirmAttendancePunches(source, month, workspace, day.employee, day.date, choices, '预览选卡')
      return { day: calculateWorkbench(source, month, next).find(d => d.employee === day.employee && d.date === day.date)! }
    } catch (cause) { return { error: cause instanceof Error ? cause.message : '无法预览' } }
  }, [confirmed, choices, source, month, workspace, day.employee, day.date])
  useEffect(() => { const el = dialog.current; el?.showModal(); return () => el?.close() }, [])
  async function save() {
    if (!confirmed || saving.current || busy || changed) return
    try {
      const next = confirmAttendancePunches(source, month, workspace, day.employee, day.date, choices, reason)
      saving.current = true; setPending(true); setError('')
      await onChange(next); onClose()
    } catch (cause) { setError(cause instanceof Error ? cause.message : '保存失败，填写内容已保留。') }
    finally { saving.current = false; setPending(false) }
  }
  return <dialog ref={dialog} className="attendance-punch-dialog" aria-labelledby="rest-punch-title"
    onClose={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); if (!saving.current) onClose() }}>
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      <header><h2 id="rest-punch-title">修改当天取卡</h2><button type="button" className="secondary" aria-label="关闭当天取卡" disabled={pending} onClick={onClose}>×</button></header>
      <p className="punch-person">{employee?.name ?? day.employee} · {day.date}</p>
      <fieldset disabled={pending || busy || changed}>
        <label className="attendance-confirm-check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />确认该员工当天出勤</label>
        <div className="attendance-confirm-cards"><table><thead><tr><th>原始打卡</th>{labels.map(label => <th key={label}>{label}</th>)}<th>来源</th></tr></thead>
          <tbody>{day.punches.map(p => <tr key={p.id} className={Object.values(choices).includes(p.id) ? 'chosen' : ''}>
            <td>{showTime(p.seconds).replace(/:00$/, '')}</td>
            {nodes.map((node, i) => <td key={node}><input type="radio" name={'rest-node-' + node} aria-label={labels[i] + ' ' + showTime(p.seconds)}
              disabled={!confirmed} checked={(choices[node] ?? preview.day?.selected[node]?.id) === p.id}
              onChange={() => { setChoices({ ...choices, [node]: p.id }); setError('') }} /></td>)}
            <td><small title={p.raw}>{p.manual ? '人工补卡' : p.cell}</small></td>
          </tr>)}</tbody></table></div>
        <label className="punch-reason">核实依据<textarea required maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /></label>
        {preview.day && <p className="punch-outcome">采用：{nodes.map(n => preview.day!.selected[n] ? showTime(preview.day!.selected[n]!.seconds).replace(/:00$/, '') : '缺卡').join(' / ')} · 认可工时 {hours(preview.day.recognizedSeconds)}h
          {preview.day.pending && <><br />{preview.day.issues.join('；')}</>}</p>}
      </fieldset>
      {(error || preview.error || changed) && <p role="alert">{changed ? '记录已更新，请关闭后重新选择。' : error || preview.error}</p>}
      <footer className="attendance-confirm-footer"><button type="button" className="secondary" disabled={pending} onClick={onClose}>取消</button>
        <button type="submit" disabled={!confirmed || pending || busy || changed || !!preview.error}>{pending ? '保存中…' : '确认并保存'}</button></footer>
    </form>
  </dialog>
}
