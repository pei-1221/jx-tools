import type { DayChange } from './save-receipt'
import { useEffect, useRef } from 'react'
import { hours } from '../domain/attendance-workbench/time'
import { DataPreview } from '../DataPreview'
import { SessionBadge } from './SessionCards'
import { ReviewSidebar } from './ReviewSidebar'
import { makeAttendanceReports } from '../domain/attendance-workbench/reports'
import { compactDailyHours } from './presentation'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  DayResult,
} from '../domain/attendance-workbench/types'

/** Native modal supplies focus trapping, Escape and focus restoration. */
export function HoursDrawer({
  open,
  onClose,
  source,
  results,
  selected,
  activeSession,
  workspace,
  month,
  busy,
  onChange,
  onSelect,
  onClean,
  receipt,
  onNext,
}: {
  open: boolean
  onClose: () => void
  source: AttendanceSource
  results: DayResult[]
  selected: DayResult
  activeSession?: number
  workspace: AttendanceWorkspace
  month: string
  busy: boolean
  onChange: (w: AttendanceWorkspace) => Promise<void>
  onSelect: (day: DayResult) => void
  onClean: () => void
  receipt: DayChange[]
  onNext: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pointerStartedOutside = useRef(false)
  const auditPane = useRef<HTMLDivElement>(null)
  function isOutside({ clientX, clientY }: Pick<MouseEvent, 'clientX' | 'clientY'>) {
    const bounds = dialog.current?.getBoundingClientRect()
    return !!bounds && (
      clientX < bounds.left || clientX >= bounds.right ||
      clientY < bounds.top || clientY >= bounds.bottom
    )
  }
  useEffect(() => {
    const node = dialog.current
    if (!open) {
      if (node?.open) node.close()
      return
    }
    if (!node?.open) node?.showModal()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [open])
  useEffect(() => {
    if (open && auditPane.current) auditPane.current.scrollTop = 0
  }, [open, selected.employee, selected.date])
  const employee = source.employees.find((e) => e.id === selected.employee)!
  const reports = makeAttendanceReports(source, results, month, workspace)
  const employeeMetrics = reports.hourMetrics.rows.find(row => row.id === employee.id)!
  const employeeDays = results.filter(
    (day) => day.employee === selected.employee
  )
  const fullRows = [
    reports.detailRows[0],
    ...reports.detailRows.slice(1).filter((r) => r[0] === selected.employee),
  ]
  const rows = compactDailyHours(fullRows, employeeDays)
  return (
    <dialog
      ref={dialog}
      className="hours-drawer"
      aria-labelledby="hours-drawer-title"
      onClose={onClose}
      onPointerDown={(event) => {
        pointerStartedOutside.current = isOutside(event)
      }}
      onClick={(event) => {
        if (pointerStartedOutside.current && isOutside(event)) onClose()
        pointerStartedOutside.current = false
      }}
    >
      <header className="hours-drawer-header">
        <div>
          <h2 id="hours-drawer-title">{employee.name} · 逐日工时</h2>
          <p>
            工号 {employee.id} · {employee.department || '未设置部门'} · {month}
            {' · 应出勤 ' +
              employeeMetrics.expected +
              'h · 认可工时 ' +
              hours(employeeDays.reduce((s, d) => s + d.recognizedSeconds, 0)) +
              'h'}
          </p>
        </div>
        <button
          className="secondary"
          onClick={onClose}
          aria-label="关闭员工工时详情"
        >
          关闭 ×
        </button>
      </header>
      <div className="hours-drawer-body">
        <section className="hours-daily-table">
          <p className="hours-daily-guide">
            上午、下午分别核验；完整时段保留，缺卡时段待核对，不补造工时。点击日期查看四个节点。
          </p>
          <DataPreview
            key={selected.employee}
            rows={rows}
            pageSize={31}
            renderCell={(row, column, cell) =>
              column === 0 ? (
                <button
                  className={
                    'review-view-link' +
                    (selected.date === cell ? ' selected-date' : '')
                  }
                  aria-current={selected.date === cell ? 'date' : undefined}
                  disabled={busy}
                  onClick={() =>
                    onSelect(
                      results.find(
                        (d) =>
                          d.employee === selected.employee && d.date === cell
                      )!
                    )
                  }
                >
                  {String(cell)}
                </button>
              ) : String(rows[0][column]).includes('状态') ? (
                <SessionBadge
                  session={
                    employeeDays.find((day) => day.date === rows[row][0])!
                      .sessions[column === 3 ? 1 : 0]
                  }
                  workspace={workspace}
                />
              ) : String(cell).includes('待核对') ? (
                <span className="hours-status incomplete">{String(cell)}</span>
              ) : (
                String(cell ?? '')
              )
            }
          />
          <p className="hours-daily-guide">
            * 仅含已确认时长，当日汇总未完整；不计算薪资。
          </p>
        </section>
        <div className="hours-drawer-audit" ref={auditPane}>
          <ReviewSidebar
            source={source}
            results={employeeDays}
            selected={selected}
            activeSession={activeSession}
            workspace={workspace}
            month={month}
            busy={busy}
            onChange={onChange}
            onSelect={onSelect}
            onClean={onClean}
            receipt={receipt}
            onNext={
              results.some(
                (day) =>
                  day.pending &&
                  (day.employee !== selected.employee ||
                    day.date !== selected.date)
              )
                ? onNext
                : undefined
            }
          />
          <details
            className="hours-source-details"
            key={selected.employee + '|' + selected.date}
          >
            <summary>当前日期的完整明细与来源</summary>
            <dl>
              {reports.detailRows[0].map((heading, column) => (
                <div key={column}>
                  <dt>{String(heading)}</dt>
                  <dd>
                    {String(
                      fullRows
                        .slice(1)
                        .find((row) => row[3] === selected.date)?.[column] ?? ''
                    ) || '—'}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      </div>
    </dialog>
  )
}
