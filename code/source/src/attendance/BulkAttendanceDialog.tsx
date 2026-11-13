import { useEffect, useRef, useState } from 'react'
import type { BulkPreview } from '../domain/attendance-bulk'
import './punch-selection.css'

export function BulkAttendanceDialog({ preview, busy, stale, error, onSave, onClose }: {
  preview: BulkPreview; busy: boolean; stale: boolean; error: string
  onSave: (rows: number[]) => Promise<void>; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const rows = preview.rows.filter(r => r.status !== '跳过')
  const [selected, setSelected] = useState(() => rows.filter(r => r.status === '通过').map(r => r.row))
  const available = rows.filter(r => r.status === '通过').map(r => r.row)
  useEffect(() => { const el = dialog.current; el?.showModal(); return () => el?.close() }, [])
  return <dialog ref={dialog} className="attendance-punch-dialog attendance-bulk-confirm" aria-labelledby="bulk-confirm-title"
    onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onClose={e => e.stopPropagation()}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); if (!busy) onClose() }}>
    <header><h2 id="bulk-confirm-title">批量确认出勤</h2><button className="secondary" aria-label="关闭批量确认" disabled={busy} onClick={onClose}>×</button></header>
    <p className="punch-person">导入预览 · {rows.length}条记录</p>
    <div className="attendance-confirm-cards"><table><thead><tr>
      <th><input type="checkbox" aria-label="全选通过记录" disabled={busy || stale || !available.length} checked={!!available.length && selected.length === available.length}
        onChange={e => setSelected(e.target.checked ? available : [])} /></th>
      {['工号', '姓名', '日期', '类型', '原始打卡', '采用卡点', '预览结果'].map(h => <th key={h}>{h}</th>)}
    </tr></thead><tbody>{rows.map(r => <tr key={r.row}>
      <td><input type="checkbox" aria-label={'选择第' + r.row + '行'} checked={selected.includes(r.row)} disabled={busy || stale || r.status !== '通过'}
        onChange={e => setSelected(e.target.checked ? [...selected, r.row] : selected.filter(n => n !== r.row))} /></td>
      {[0, 1, 2, 5, 4].map(i => <td key={i}>{String(r.raw[i] ?? '')}</td>)}
      <td>{r.selectedPunches || '—'}</td><td>{r.pending || r.status !== '通过'
        ? <span className="status-warning">{r.errors.join('；') || r.resultText}</span> : r.resultText}</td>
    </tr>)}</tbody></table></div>
    <p className="punch-outcome">确认出勤不补造打卡，缺卡仍保留待核对。</p>
    {(error || stale) && <p role="alert">{stale ? '考勤数据已变化，请重新导入校验。' : error}</p>}
    <footer className="attendance-confirm-footer"><button className="secondary" disabled={busy} onClick={onClose}>取消</button>
      <button disabled={busy || stale || !selected.length} onClick={() => void onSave(selected)}>{busy ? '保存中…' : '确认保存'}</button></footer>
  </dialog>
}
