import { useEffect, useMemo, useRef, useState } from 'react'
import type { AttendanceSource, AttendanceWorkspace, DayResult } from '../domain/attendance-workbench/types'
import { matchesPunchNode, selectedPunchAt } from '../domain/attendance-workbench/punch-validation'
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
/** 打开打卡节点修改界面并检查是否有可用选择。 */
export function PunchSelectionDialog(props: PunchSelectionProps) {
  return props.day.rest && isRestDate(props.day.date, props.day.dayRules??props.workspace.rules)
    ? <RestDayPunchDialog {...props} /> : <ExistingPunchSelectionDialog {...props} />
}
/** 列出该节点可采用的原始卡点并处理选择。 */
function ExistingPunchSelectionDialog({ source, workspace, day, month, node, busy, onChange, onClose }: PunchSelectionProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const saving = useRef(false)
  const initial = useRef(workspace)
  const original = selectedPunchAt(day, node)
  const [selected, setSelected] = useState(original?.id ?? '')
  const [reason, setReason] = useState('')
  const [automatic, setAutomatic] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const changed = initial.current !== workspace
  const employee = source.employees.find(/* 按当天结果中的工号关联员工档案。 */ (e) => e.id === day.employee)
  /** 把卡点秒数转换为界面时间。 */
  const stamp = (value: number) => showTime(value).replace(/:00$/, '')
  const label = node % 2 === 0 ? '上班卡' : '下班卡'
  const hasOverride = (workspace.punchOverrides ?? []).some(/* 匹配同一员工、日期下当前节点或旧模式遗留的人工选择。 */ (p) =>
    p.employee === day.employee && p.date === day.date && (p.node === node || p.mode !== (day.dayRules??workspace.rules).mode || !matchesPunchNode(day, p.node, p.segmentKey)))
  const preview = useMemo(/* 在临时工作区试算人工选卡，供保存前核对当天结果。 */ () => {
    if (!automatic && !selected) return { error: '请选择当天采用的卡点。' }
    try {
      const next = changePunchSelection(source, month, workspace, day.employee, day.date,
        node, automatic ? null : selected, '预览选卡')
      return { day: calculateWorkbench(source, month, next).find(/* 按工号和日期关联同一天的计算结果。 */ (d) => d.employee === day.employee && d.date === day.date)! }
    } catch (cause) { return { error: cause instanceof Error ? cause.message : '无法预览' } }
  }, [source, month, workspace, day.employee, day.date, node, automatic, selected])
  const adopted = preview.day && selectedPunchAt(preview.day, node)
  useEffect(/* 同步组件与外部状态，打开模态窗口。 */ () => {
    const el = dialog.current
    el?.showModal()
    return /* 退出当前作用域时，关闭当前资源。 */ () => { el?.close() }
  }, [])
  /** 保存已核对的节点选择。 */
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
      onClose={/* 窗口关闭后，阻止当前事件继续冒泡。 */ (e) => e.stopPropagation()}
      onClick={/* 点击时，阻止当前事件继续冒泡。 */ (e) => e.stopPropagation()} onPointerDown={/* 按下指针时，阻止当前事件继续冒泡。 */ (e) => e.stopPropagation()}
      onCancel={/* 取消时，通知调用方执行 onClose。 */ (e) => { e.preventDefault(); e.stopPropagation(); if (!saving.current) onClose() }}>
      <form onSubmit={/* 提交表单时，保存已核对的节点选择。 */ (e) => { e.preventDefault(); void save() }}>
        <header><h2 id="punch-dialog-title">修改当天取卡</h2>
          <button type="button" className="secondary" aria-label="关闭当天取卡" disabled={pending} onClick={onClose}>×</button>
        </header>
        <p className="punch-person">{employee?.name ?? day.employee} · {day.date}</p>
        <fieldset disabled={pending || busy || changed}>
          <legend>{label}</legend>
          <div className="punch-options">
            {day.punches.map(/* 转换 punches 中的每一项，生成带标签的控件。 */ (p) => <label key={p.id} className={!automatic && selected === p.id ? 'chosen' : ''}>
              <input type="radio" name="day-punch" value={p.id} checked={!automatic && selected === p.id}
                onChange={/* 输入或选择改变时，更新选中项，更新automatic为假。 */ () => { setSelected(p.id); setAutomatic(false); setError('') }} />
              <span>{stamp(p.seconds)}</span><span>{p.manual ? '人工补卡' : '原始打卡'}</span>
              <small title={p.raw}>{p.cell}</small>
            </label>)}
            {!day.punches.length && <p>当天没有打卡记录，请先补卡。</p>}
          </div>
          {automatic && <p className="punch-auto">恢复该节点的自动取卡</p>}
          {preview.day && <div className="punch-comparison">
            <div><span>采用卡点</span><span>{original ? stamp(original.seconds) : '—'}</span><span>→</span><strong>{adopted ? stamp(adopted.seconds) : '—'}</strong></div>
            <div><span>打卡工时</span><span>{hours(day.workedSeconds)}h</span><span>→</span><strong>{hours(preview.day.workedSeconds)}h</strong></div>
          </div>}
          {preview.day && <p className="punch-outcome">{preview.day.pending
            ? preview.day.issues.join('；')
            : preview.day.earlySeconds ? `早退 ${hours(preview.day.earlySeconds)}h`
              : day.notes.some(/* 检查是否存在满足“类型等于“休息日确认””的记录。 */ (n) => n.type === '休息日确认') ? '按已登记的排休时段计算，不计早退。' : '按采用卡点重新计算。'}</p>}
          <label className="punch-reason">核实依据
            <textarea required maxLength={1000} value={reason} onChange={/* 输入或选择改变时，更新原因。 */ (e) => setReason(e.target.value)} />
          </label>
        </fieldset>
        {(error || preview.error || changed) && <p role="alert">{changed ? '记录已更新，请关闭后重新选择。' : error || preview.error}</p>}
        <footer>
          <button type="button" className="punch-auto-button" disabled={!hasOverride || pending || busy || changed}
            onClick={/* 点击时，更新automatic为真，更新错误信息为“”。 */ () => { setAutomatic(true); setError('') }}>恢复自动取卡</button>
          <button type="button" className="secondary" disabled={pending} onClick={onClose}>取消</button>
          <button type="submit" disabled={pending || busy || changed || !!preview.error}>{pending ? '保存中…' : '保存并重新计算'}</button>
        </footer>
      </form>
    </dialog>
  )
}
