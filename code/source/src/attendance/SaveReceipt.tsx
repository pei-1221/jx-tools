import type { DayChange } from './save-receipt'
/** 列出此次保存影响的日期及其核对结果。 */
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
  const detail = changes.map(/* 逐个员工日期展示保存后发生变化的项目。 */ (change) => (
    <div key={change.employee + '|' + change.date}>
      <b>
        {change.name} · {change.date}
      </b>
      <ul>
        {change.lines.map(/* 保留该员工当天每一条结果差异，便于核对。 */ (line) => (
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
