import { useEffect, useMemo, useRef, useState } from 'react'
import type { PunchSelectionProps } from './PunchSelectionDialog'
import { confirmAttendancePunches } from '../domain/attendance-workbench/attendance-confirmation'
import { calculateWorkbench } from '../domain/attendance-workbench/calculate'
import { hours, showTime } from '../domain/attendance-workbench/time'

/** 核对休息日打卡并收集实际工作或休息结论。 */
export function RestDayPunchDialog({ source, workspace, day, month, busy, onChange, onClose }: PunchSelectionProps) {
  const dialog = useRef<HTMLDialogElement>(null), initial = useRef(workspace), saving = useRef(false)
  const [confirmed, setConfirmed] = useState(false), [choices, setChoices] = useState<Record<number, string>>({})
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [pending, setPending] = useState(false)
  const changed = initial.current !== workspace
  const nodes = (day.dayRules??workspace.rules).mode === 'two' ? [0, 3] : [0, 1, 2, 3]
  const labels = (day.dayRules??workspace.rules).mode === 'two' ? ['上班卡', '下班卡'] : ['上午上班', '上午下班', '下午上班', '下午下班']
  const employee = source.employees.find(/* 按当天结果中的工号关联员工档案。 */ e => e.id === day.employee)
  const preview = useMemo(/* 用当前所选卡点试算休息日出勤，并取出该员工当天的预览结果。 */ () => {
    if (!confirmed) return {}
    try {
      const next = confirmAttendancePunches(source, month, workspace, day.employee, day.date, choices, '预览选卡')
      return { day: calculateWorkbench(source, month, next).find(/* 按工号和日期关联同一天的计算结果。 */ d => d.employee === day.employee && d.date === day.date)! }
    } catch (cause) { return { error: cause instanceof Error ? cause.message : '无法预览' } }
  }, [confirmed, choices, source, month, workspace, day.employee, day.date])
  useEffect(/* 同步组件与外部状态，打开模态窗口。 */ () => { const el = dialog.current; el?.showModal(); return /* 退出当前作用域时，关闭当前资源。 */ () => el?.close() }, [])
  /** 保存当前休息日核对结果。 */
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
    onClose={/* 窗口关闭后，阻止当前事件继续冒泡。 */ e => e.stopPropagation()} onClick={/* 点击时，阻止当前事件继续冒泡。 */ e => e.stopPropagation()} onPointerDown={/* 按下指针时，阻止当前事件继续冒泡。 */ e => e.stopPropagation()}
    onCancel={/* 取消时，通知调用方执行 onClose。 */ e => { e.preventDefault(); e.stopPropagation(); if (!saving.current) onClose() }}>
    <form onSubmit={/* 提交表单时，保存当前休息日核对结果。 */ e => { e.preventDefault(); void save() }}>
      <header><h2 id="rest-punch-title">修改当天取卡</h2><button type="button" className="secondary" aria-label="关闭当天取卡" disabled={pending} onClick={onClose}>×</button></header>
      <p className="punch-person">{employee?.name ?? day.employee} · {day.date}</p>
      <fieldset disabled={pending || busy || changed}>
        <label className="attendance-confirm-check"><input type="checkbox" checked={confirmed} onChange={/* 输入或选择改变时，更新confirmed。 */ e => setConfirmed(e.target.checked)} />确认该员工当天出勤</label>
        <div className="attendance-confirm-cards"><table><thead><tr><th>原始打卡</th>{labels.map(/* 转换 labels 中的每一项，生成列标题。 */ label => <th key={label}>{label}</th>)}<th>来源</th></tr></thead>
          <tbody>{day.punches.map(/* 逐条展示休息日的原始打卡，标记已选为上下班依据的记录。 */ p => <tr key={p.id} className={Object.values(choices).includes(p.id) ? 'chosen' : ''}>
            <td>{showTime(p.seconds).replace(/:00$/, '')}</td>
            {nodes.map(/* 转换 nodes 中的每一项，生成数据单元格。 */ (node, i) => <td key={node}><input type="radio" name={'rest-node-' + node} aria-label={labels[i] + ' ' + showTime(p.seconds)}
              disabled={!confirmed} checked={(choices[node] ?? preview.day?.selected[node]?.id) === p.id}
              onChange={/* 输入或选择改变时，更新choices，更新错误信息为“”。 */ () => { setChoices({ ...choices, [node]: p.id }); setError('') }} /></td>)}
            <td><small title={p.raw}>{p.manual ? '人工补卡' : p.cell}</small></td>
          </tr>)}</tbody></table></div>
        <label className="punch-reason">核实依据<textarea required maxLength={1000} value={reason} onChange={/* 输入或选择改变时，更新原因。 */ e => setReason(e.target.value)} /></label>
        {preview.day && <p className="punch-outcome">采用：{nodes.map(/* 转换 nodes 中的每一项，按preview.day!.selected[n]选择对应结果。 */ n => preview.day!.selected[n] ? showTime(preview.day!.selected[n]!.seconds).replace(/:00$/, '') : '缺卡').join(' / ')} · 认可工时 {hours(preview.day.recognizedSeconds)}h
          {preview.day.pending && <><br />{preview.day.issues.join('；')}</>}</p>}
      </fieldset>
      {(error || preview.error || changed) && <p role="alert">{changed ? '记录已更新，请关闭后重新选择。' : error || preview.error}</p>}
      <footer className="attendance-confirm-footer"><button type="button" className="secondary" disabled={pending} onClick={onClose}>取消</button>
        <button type="submit" disabled={!confirmed || pending || busy || changed || !!preview.error}>{pending ? '保存中…' : '确认并保存'}</button></footer>
    </form>
  </dialog>
}
