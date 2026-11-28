import type {
  AttendanceSource,
  DayResult,
} from '../domain/attendance-workbench/types'
import { ReviewIcon } from './ReviewIcon'
/** 展示当前考勤计算结果的概要。 */
export function AttendanceSummary({
  source,
  results,
  bulkOpen,
  onToggleBulk,
  onStartReview,
}: {
  source: AttendanceSource
  results: DayResult[]
  bulkOpen: boolean
  onToggleBulk: () => void
  onStartReview?: () => void
}) {
  const items = [
    { label: '员工', value: source.employees.length, icon: 'people', unit: '' },
    {
      label: '待核对',
      value: results.filter(/* 只列仍需人工核对的记录。 */ (d) => d.pending).length,
      icon: 'alert',
      unit: ' 人日',
      tone: 'review-metric-danger',
    },
    {
      label: '休假',
      value: results.filter(/* 保留满足“leaveSeconds大于0”的记录。 */ (d) => d.leaveSeconds > 0).length,
      icon: 'calendar',
      unit: ' 人日',
    },
    {
      label: '休息日有卡',
      value: results.filter(/* 保留满足“休息且长度”的记录。 */ (d) => d.rest && d.punches.length).length,
      icon: 'calendar',
      unit: ' 人日',
      tone: 'review-metric-warning',
    },
  ] as const
  return (
    <div className="review-metrics">
      {items.map(/* 按摘要定义逐项显示当前考勤指标。 */ (item) => (
        <div
          key={item.label}
          className={'tone' in item ? item.tone : ''}
          data-review-cleared={item.label === '待核对' && item.value === 0 ? '' : undefined}
        >
          <ReviewIcon name={item.icon} />
          <section>
            <span>{item.label}</span>
            <strong>
              {item.value}
              <small>{item.unit}</small>
            </strong>
          </section>
          {item.label === '待核对' && (
            <div
              className="review-summary-actions"
              role="group"
              aria-label="待核对操作"
            >
              <button disabled={!onStartReview} onClick={onStartReview}>
                开始核对
              </button>
              <button
                className="secondary"
                aria-expanded={bulkOpen}
                aria-controls="attendance-bulk-panel"
                onClick={onToggleBulk}
              >
                批量处理 <ReviewIcon name="chevron" />
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
