import { useEffect, useRef, useState } from 'react'
import type { BulkPreview } from '../domain/attendance-bulk'
import './punch-selection.css'

/** 在对话框中提供批量补充记录操作。 */
export function BulkAttendanceDialog({ preview, busy, stale, error, onSave, onClose }: {
  preview: BulkPreview; busy: boolean; stale: boolean; error: string
  onSave: (rows: number[]) => Promise<void>; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const rows = preview.rows.filter(/* 保留满足“状态不等于“跳过””的记录。 */ r => r.status !== '跳过')
  const [selected, setSelected] = useState(/* 建立初始状态，转换各项数据。 */ () => rows.filter(/* 保留满足“状态等于“通过””的记录。 */ r => r.status === '通过').map(/* 初始只选择当前预览中通过校验的源行。 */ r => r.row))
  const available = rows.filter(/* 保留满足“状态等于“通过””的记录。 */ r => r.status === '通过').map(/* 重新汇总全部可选行号，供全选及部分选择使用。 */ r => r.row)
  useEffect(/* 同步组件与外部状态，打开模态窗口。 */ () => { const el = dialog.current; el?.showModal(); return /* 退出当前作用域时，关闭当前资源。 */ () => el?.close() }, [])
  return <dialog ref={dialog} className="attendance-punch-dialog attendance-bulk-confirm" aria-labelledby="bulk-confirm-title"
    onClick={/* 点击时，阻止当前事件继续冒泡。 */ e => e.stopPropagation()} onPointerDown={/* 按下指针时，阻止当前事件继续冒泡。 */ e => e.stopPropagation()} onClose={/* 窗口关闭后，阻止当前事件继续冒泡。 */ e => e.stopPropagation()}
    onCancel={/* 取消时，通知调用方执行 onClose。 */ e => { e.preventDefault(); e.stopPropagation(); if (!busy) onClose() }}>
    <header><h2 id="bulk-confirm-title">批量确认出勤</h2><button className="secondary" aria-label="关闭批量确认" disabled={busy} onClick={onClose}>×</button></header>
    <p className="punch-person">导入预览 · {rows.length}条记录</p>
    <div className="attendance-confirm-cards"><table><thead><tr>
      <th><input type="checkbox" aria-label="全选通过记录" disabled={busy || stale || !available.length} checked={!!available.length && selected.length === available.length}
        onChange={/* 输入或选择改变时，更新选中项。 */ e => setSelected(e.target.checked ? available : [])} /></th>
      {['工号', '姓名', '日期', '类型', '原始打卡', '采用卡点', '预览结果'].map(/* 显示批量确认用的原卡、采用卡点和预览结果列名。 */ h => <th key={h}>{h}</th>)}
    </tr></thead><tbody>{rows.map(/* 按源行逐条显示员工、日期、原始凭据和确认结果。 */ r => <tr key={r.row}>
      <td><input type="checkbox" aria-label={'选择第' + r.row + '行'} checked={selected.includes(r.row)} disabled={busy || stale || r.status !== '通过'}
        onChange={/* 输入或选择改变时，更新选中项。 */ e => setSelected(e.target.checked ? [...selected, r.row] : selected.filter(/* 保留满足“n不等于行”的记录。 */ n => n !== r.row))} /></td>
      {[0, 1, 2, 5, 4].map(/* 转换 [0, 1, 2, 5, 4] 中的每一项，生成数据单元格。 */ i => <td key={i}>{String(r.raw[i] ?? '')}</td>)}
      <td>{r.selectedPunches || '—'}</td><td>{r.pending || r.status !== '通过'
        ? <span className="status-warning">{r.errors.join('；') || r.resultText}</span> : r.resultText}</td>
    </tr>)}</tbody></table></div>
    <p className="punch-outcome">确认出勤不补造打卡，缺卡仍保留待核对。</p>
    {(error || stale) && <p role="alert">{stale ? '考勤数据已变化，请重新导入校验。' : error}</p>}
    <footer className="attendance-confirm-footer"><button className="secondary" disabled={busy} onClick={onClose}>取消</button>
      <button disabled={busy || stale || !selected.length} onClick={/* 点击时，为验收组件提供保存回调。 */ () => void onSave(selected)}>{busy ? '保存中…' : '确认保存'}</button></footer>
  </dialog>
}
