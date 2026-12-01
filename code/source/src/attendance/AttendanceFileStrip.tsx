import type { ReactNode } from 'react'
import { ReviewIcon } from './ReviewIcon'
/** 显示当前考勤文件及对应操作。 */
export function AttendanceFileStrip({
  fileName,
  month,
  count,
  blocks,
  busy,
  onReplace,
  projectPanel,
  onRules,
}: {
  fileName: string
  month: string
  count: number
  blocks: boolean
  busy: boolean
  onReplace: () => void
  projectPanel: ReactNode
  onRules: () => void
}) {
  return (
    <div className="review-file-strip">
      <span className="review-file-icon">
        <ReviewIcon name="file" />
      </span>
      <strong>{fileName}</strong>
      <span className="review-file-meta">{month.replace('-', '年')}月</span>
      <span className="review-file-meta">员工 {count} 人</span>
      <span className="review-source-kind">
        来源：{blocks ? '员工区块月表' : '通用考勤表'}
      </span>
      <div className="review-file-actions">
        <button className="secondary" disabled={busy} onClick={onReplace}>
          <ReviewIcon name="swap" />
          更换文件
        </button>
        <button className="secondary" disabled={busy} onClick={onRules}>
          <ReviewIcon name="settings" />
          查看规则
        </button>
        {projectPanel}
      </div>
    </div>
  )
}
