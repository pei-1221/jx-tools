import {transferMatrixRows,transferMatrixCell} from '../domain/attendance-workbench/shift-transfer'
import { Fragment } from 'react'
import { ReportScroll } from './ReportScroll'
import { SessionBadge } from './SessionCards'
import { sessionStatusText } from '../domain/attendance-workbench/sessions'
import type {
  AttendanceWorkspace,
  DayResult,
  Employee,
} from '../domain/attendance-workbench/types'

/** 以员工和日期为维度展示月度考勤状态。 */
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
    results.map(/* 按员工和日期索引日结果，避免在月表每个格子重复全面查找。 */ (day) => [day.employee + '|' + day.date, day])
  )
  return (
    <ReportScroll className="monthly-scroll monthly-sessions">
      <table>
        <thead>
          <tr>
            <th className="identity employee-id">工号</th>
            <th className="identity employee-name">姓名</th>
            <th className="identity employee-department">部门</th>
            <th className="identity session-label">时段</th>
            {dates.map(/* 转换 dates 中的每一项，生成列标题。 */ (date) => (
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
          {employees.map(/* 转换 员工 中的每一项，生成一组页面元素。 */ (employee) => {
            const bandRows=transferMatrixRows(byDay,employee.id,dates),count=bandRows.length
            return <Fragment key={employee.id}>
              {Array.from({ length: count }, /* 为当前月份的每一天生成对应列。 */ (_, index) => (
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
                    {bandRows[index].label}
                  </td>
                  {dates.map(/* 把该员工当天的班段状态及异常映射到月报单元格。 */ (date) => {
                    const day = byDay.get(employee.id + '|' + date)!,
                      {session,position,empty} = transferMatrixCell(day,bandRows[index],index)
                    if(!session)return <td key={date}>{empty}</td>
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
                            onClick={/* 点击时，通知调用方执行 onSelect。 */ () => onSelect(day, position)}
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
          })}
        </tbody>
      </table>
    </ReportScroll>
  )
}
