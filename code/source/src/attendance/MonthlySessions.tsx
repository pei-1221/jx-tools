import { Fragment } from 'react'
import { ReportScroll } from './ReportScroll'
import { SessionBadge } from './SessionCards'
import { sessionStatusText } from '../domain/attendance-workbench/sessions'
import type {
  AttendanceWorkspace,
  DayResult,
  Employee,
} from '../domain/attendance-workbench/types'

export function MonthlySessions({
  employees,
  dates,
  results,
  workspace,
  selectedKey,
  busy,
  onSelect,
  readOnly = false,
}: {
  employees: Employee[]
  dates: string[]
  results: DayResult[]
  workspace: AttendanceWorkspace
  selectedKey?: string
  busy: boolean
  readOnly?: boolean
  onSelect: (day: DayResult, session?: number) => void
}) {
  const byDay = new Map(
    results.map((day) => [day.employee + '|' + day.date, day])
  )
  const count = workspace.rules.mode === 'four' ? 2 : 1
  return (
    <ReportScroll className="monthly-scroll monthly-sessions">
      <table>
        <thead>
          <tr>
            <th className="identity employee-id">工号</th>
            <th className="identity employee-name">姓名</th>
            <th className="identity employee-department">部门</th>
            <th className="identity session-label">时段</th>
            {dates.map((date) => (
              <th key={date}>
                {date.slice(-2)}
                <small>
                  {
                    ['日', '一', '二', '三', '四', '五', '六'][
                      new Date(date + 'T00:00:00Z').getUTCDay()
                    ]
                  }
                </small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {employees.map((employee) => (
            <Fragment key={employee.id}>
              {Array.from({ length: count }, (_, index) => (
                <tr
                  key={index}
                  className={
                    index === 0 ? 'session-first-row' : 'session-second-row'
                  }
                >
                  {index === 0 && (
                    <>
                      <td rowSpan={count} className="identity employee-id">
                        {employee.id}
                      </td>
                      <td rowSpan={count} className="identity employee-name">
                        {employee.name}
                      </td>
                      <td
                        rowSpan={count}
                        className="identity employee-department"
                      >
                        {employee.department}
                      </td>
                    </>
                  )}
                  <td className="identity session-label">
                    {count === 1 ? '全天' : index === 0 ? '上午' : '下午'}
                  </td>
                  {dates.map((date) => {
                    const day = byDay.get(employee.id + '|' + date)!,
                      session = day.sessions[index]
                    return (
                      <td key={date}>
                        {readOnly ? (
                          <SessionBadge
                            session={session}
                            workspace={workspace}
                          />
                        ) : (
                          <button
                            className={
                              'session-cell' +
                              (selectedKey === employee.id + '|' + date
                                ? ' focused'
                                : '')
                            }
                            title={
                              sessionStatusText(session) +
                              (session.issues.length
                                ? '：' + session.issues.join('；')
                                : '')
                            }
                            aria-label={`${employee.name} ${date} ${session.label} ${sessionStatusText(session)}`}
                            disabled={busy}
                            onClick={() => onSelect(day, index)}
                          >
                            <SessionBadge
                              session={session}
                              workspace={workspace}
                              markPending
                            />
                          </button>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </ReportScroll>
  )
}
