import type { DayChange } from './save-receipt'
export function SaveReceipt({
  changes,
  onNext,
  onEdit,
}: {
  changes: DayChange[]
  onNext?: () => void
  onEdit?: () => void
}) {
  if (!changes.length) return null
  const detail = changes.map((change) => (
    <div key={change.employee + '|' + change.date}>
      <b>
        {change.name} · {change.date}
      </b>
      <ul>
        {change.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  ))
  return (
    <section className="record-change-receipt" role="status">
      <strong>✓ 已保存并更新考勤</strong>
      {changes.length === 1 ? (
        detail
      ) : (
        <details>
          <summary>查看 {changes.length} 个人日的变化</summary>
          <div className="record-change-list">{detail}</div>
        </details>
      )}
      <small>已更新明细、天数、工时与本设备项目。</small>
      {onEdit && (
        <button className="secondary" onClick={onEdit}>
          修改此记录
        </button>
      )}
      {onNext && (
        <button className="secondary" onClick={onNext}>
          继续核对下一项
        </button>
      )}
    </section>
  )
}
