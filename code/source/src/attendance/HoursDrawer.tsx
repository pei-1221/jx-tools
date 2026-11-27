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
/** 显示指定员工的逐日工时和选定日期的核对信息。 */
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
  /** 判断操作位置是否落在指定区域外。 */
  function isOutside({ clientX, clientY }: Pick<MouseEvent, 'clientX' | 'clientY'>) {
    const bounds = dialog.current?.getBoundingClientRect()
    return !!bounds && (
      clientX < bounds.left || clientX >= bounds.right ||
      clientY < bounds.top || clientY >= bounds.bottom
    )
  }
  useEffect(/* 同步组件与外部状态，关闭当前资源，打开模态窗口。 */ () => {
    const node = dialog.current
    if (!open) {
      if (node?.open) node.close()
      return
    }
    if (!node?.open) node?.showModal()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return /* 退出当前作用域时，更新overflow。 */ () => {
      document.body.style.overflow = previousOverflow
    }
  }, [open])
  useEffect(/* 打开抽屉或切换员工日期时将打卡核对区滚回顶部。 */ () => {
    if (open && auditPane.current) auditPane.current.scrollTop = 0
  }, [open, selected.employee, selected.date])
  const employee = source.employees.find(/* 查找首个满足“标识等于选中项的员工”的记录。 */ (e) => e.id === selected.employee)!
  const reports = makeAttendanceReports(source, results, month, workspace)
  const employeeMetrics = reports.hourMetrics.rows.find(/* 查找首个满足“行的标识等于员工的标识”的记录。 */ row => row.id === employee.id)!
  const employeeDays = results.filter(
    /** 保留满足“当天结果的员工等于选中项的员工”的记录。 */
    (day) => day.employee === selected.employee
  )
  const fullRows = [
    reports.detailRows[0],
    ...reports.detailRows.slice(1).filter(/* 保留满足“r[0]等于选中项的员工”的记录。 */ (r) => r[0] === selected.employee),
  ]
  const rows = compactDailyHours(fullRows, employeeDays)
  return (
    <dialog
      ref={dialog}
      className="hours-drawer"
      aria-labelledby="hours-drawer-title"
      onClose={onClose}
      onPointerDown={/* 按下指针时，判断操作位置是否落在指定区域外。 */ (event) => {
        pointerStartedOutside.current = isOutside(event)
      }}
      onClick={/* 点击时，判断操作位置是否落在指定区域外，通知调用方执行 onClose。 */ (event) => {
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
              hours(employeeDays.reduce(/* 累计 employeeDays 中的每一项，合并 s 和 recognizedSeconds。 */ (s, d) => s + d.recognizedSeconds, 0)) +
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
            renderCell={/* 按列等于0选择对应结果。 */ (row, column, cell) =>
              column === 0 ? (
                <button
                  className={
                    'review-view-link' +
                    (selected.date === cell ? ' selected-date' : '')
                  }
                  aria-current={selected.date === cell ? 'date' : undefined}
                  disabled={busy}
                  onClick={/* 点击时，通知调用方执行 onSelect。 */ () =>
                    onSelect(
                      results.find(
                        /** 查找首个满足“员工等于选中项的员工且日期等于cell”的记录。 */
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
                    employeeDays.find(/* 查找首个满足“当天结果的日期等于rows[row][0]”的记录。 */ (day) => day.date === rows[row][0])!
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
                /** 寻找另一项待核对结果供连续审核。 */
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
              {reports.detailRows[0].map(/* 按当前明细表表头逐列展示员工的工时依据。 */ (heading, column) => (
                <div key={column}>
                  <dt>{String(heading)}</dt>
                  <dd>
                    {String(
                      fullRows
                        .slice(1)
                        .find(/* 查找首个满足“row[3]等于选中项的日期”的记录。 */ (row) => row[3] === selected.date)?.[column] ?? ''
                    ) || '—'}
                  </dd>
                </div>
              ))}
            </dl>
            {selected.notes.some(note => note.originalType) && <section>
              <h3>补充记录原文</h3>
              <ul>{selected.notes.filter(note => note.originalType).map(note => (
                <li key={note.id}>{note.start}–{note.end} · {note.originalType}</li>
              ))}</ul>
            </section>}
          </details>
        </div>
      </div>
    </dialog>
  )
}
