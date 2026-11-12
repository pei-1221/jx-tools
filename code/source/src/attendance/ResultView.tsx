import { hoursExplanation } from '../domain/attendance-report-labels'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { PendingReviewIcon, ReviewIcon } from './ReviewIcon'
import { ReportScroll } from './ReportScroll'
import { summaryColumnIndices, summaryHeading } from './presentation'
import { MonthlySessions } from './MonthlySessions'
import { DayCalculationHelp } from './DayCalculationHelp'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  DayResult,
} from '../domain/attendance-workbench/types'
import {
  attendanceLabel,
  defaultSymbols,
  statusLabels,
} from '../domain/attendance-workbench/types'
import { makeAttendanceReports } from '../domain/attendance-workbench/reports'
export function ResultView({
  source,
  results,
  month,
  workspace,
  onSelect,
  onChange,
  busy,
  selectedKey,
  tab,
  onTab,
  onToggleSidebar,
  reportActions,
}: {
  source: AttendanceSource
  results: DayResult[]
  month: string
  workspace: AttendanceWorkspace
  onSelect: (d: DayResult, session?: number) => void
  onChange: (w: AttendanceWorkspace) => Promise<void>
  busy: boolean
  selectedKey?: string
  tab: 'monthly' | 'days' | 'hours'
  onTab: (tab: 'monthly' | 'days' | 'hours') => void
  onToggleSidebar: () => void
  reportActions: ReactNode
}) {
  const [pageSize, setPageSize] = useState(20)
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all'),
    [department, setDepartment] = useState(''),
    [page, setPage] = useState(0),
    [symbolDraft, setSymbolDraft] = useState({ ...workspace.symbols }),
    [symbolError, setSymbolError] = useState(''),
    [symbolSaving, setSymbolSaving] = useState(false),
    [symbolMessage, setSymbolMessage] = useState(''),
    [showBreakdown, setShowBreakdown] = useState(false),
    [showExplanation, setShowExplanation] = useState(false)
  const reports = makeAttendanceReports(source, results, month, workspace)
  const summaryColumns = summaryColumnIndices(
    reports.summaryRows[0],
    showBreakdown
  )
  const match = (d: DayResult) =>
    filter === 'all' ||
    (filter === 'pending'
      ? d.pending
      : filter === 'late'
        ? d.statuses.some((s) => s === '迟到' || s === '早退')
        : d.statuses.some((s) =>
            ['请假', '年假', '调休', '病假', '事假', '其他假'].includes(s)
          ))
  const employees = source.employees.filter(
    (e) =>
      (!department || e.department === department) &&
      [e.id, e.name, e.department].join(' ').includes(search) &&
      results.some((d) => d.employee === e.id && match(d))
  )
  const included = new Set(employees.map((employee) => employee.id))
  const filteredReports = makeAttendanceReports(
    { ...source, employees },
    results.filter((day) => included.has(day.employee)),
    month,
    workspace
  )
  const filteredTotals = filteredReports.summaryRows.at(-1)!
  const dayColumns = reports.dayRows[0].map((_, i) => i).filter((i) =>
    showBreakdown || [0, 1, 2, 3, 4, 5, 7, 12, 15, 16].includes(i))
  const dates = [...new Set(results.map((d) => d.date))]
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(employees.length / pageSize) - 1)
  )
  const shownDates = dates
  const visibleEmployees = employees.slice(
    currentPage * pageSize,
    currentPage * pageSize + pageSize
  )
  const selectedEmployeeIndex = employees.findIndex(
    (employee) => employee.id === selectedKey?.split('|')[0]
  )
  useEffect(() => {
    if (selectedEmployeeIndex >= 0)
      setPage(Math.floor(selectedEmployeeIndex / pageSize))
  }, [selectedKey, selectedEmployeeIndex, pageSize])
  return (
    <section className="card attendance-table-card">
      {reportActions}
      <div className="attendance-tabs" role="tablist" aria-label="考勤报表">
        <button
          role="tab"
          aria-selected={tab === 'monthly'}
          className={tab === 'monthly' ? 'selected' : 'secondary'}
          onClick={() => onTab('monthly')}
        >
          月度考勤明细
        </button>
        <button role="tab" aria-selected={tab === 'days'}
          className={tab === 'days' ? 'selected' : 'secondary'} onClick={() => onTab('days')}>
          天数统计
        </button>
        <button
          role="tab"
          aria-selected={tab === 'hours'}
          className={tab === 'hours' ? 'selected' : 'secondary'}
          onClick={() => onTab('hours')}
        >
          工时表
        </button>
        <button
          className="secondary review-details-toggle"
          onClick={onToggleSidebar}
        >
          查看员工逐日明细 ↗
        </button>
      </div>
      <p className="review-table-guide">
        {tab === 'monthly'
          ? workspace.rules.mode === 'four'
            ? '每位员工分上午、下午两行。点击状态查看对应时段打卡依据；左右滚动查看整月。'
            : '两次打卡按全天班次展示，不拆分虚构的上下午工时。'
          : '每行是一位员工的月度工时，点击“查看明细”核对逐日工时与原始打卡。'}
        筛选仅影响查看，导出包含本月全部员工。
        {tab === 'monthly' && (
          <span className="pending-review-guide">
            <PendingReviewIcon /> 需核对
          </span>
        )}
      </p>
      <div className="review-table-toolbar">
        <label className="review-search">
          <span className="sr-only">搜索员工</span>
          <ReviewIcon name="search" />
          <input
            placeholder="搜索员工、工号、姓名"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(0)
            }}
          />
        </label>
        <label className="review-department">
          <span className="sr-only">部门</span>
          <select
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value)
              setPage(0)
            }}
          >
            <option value="">部门：全部</option>
            {[
              ...new Set(
                source.employees.map((e) => e.department).filter(Boolean)
              ),
            ].map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <div
          className="review-filter-buttons"
          role="group"
          aria-label="核对筛选"
        >
          {[
            ['all', '全部'],
            ['pending', '待核对'],
            ['late', '迟到早退'],
            ['leave', '请假'],
          ].map(([key, label]) => (
            <button
              key={key}
              className={filter === key ? 'active' : 'secondary'}
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key)
                setPage(0)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="review-page-size">
          每页员工
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value))
              setPage(0)
            }}
          >
            <option value={20}>20 人</option>
            <option value={50}>50 人</option>
          </select>
        </label>
      </div>
      {tab === 'monthly' && (
        <>
          <MonthlySessions
            employees={visibleEmployees}
            dates={shownDates}
            results={results}
            workspace={workspace}
            selectedKey={selectedKey}
            busy={busy}
            onSelect={onSelect}
          />
          <div className="review-table-pagination">
            <span>
              共 {employees.length} 人 · 显示{' '}
              {employees.length ? currentPage * pageSize + 1 : 0}–
              {Math.min((currentPage + 1) * pageSize, employees.length)} 人
            </span>
            <div className="review-employee-pages">
              <button
                className="secondary"
                disabled={!currentPage}
                onClick={() => setPage(currentPage - 1)}
              >
                ‹ 上一页
              </button>
              <span>{currentPage + 1}</span>
              <button
                className="secondary"
                disabled={(currentPage + 1) * pageSize >= employees.length}
                onClick={() => setPage(currentPage + 1)}
              >
                下一页 ›
              </button>
            </div>
          </div>
        </>
      )}
      {tab === 'days' && (
        <>
          <div className="hours-view-options">
            <button
              className="secondary"
              aria-pressed={showBreakdown}
              onClick={() => setShowBreakdown(!showBreakdown)}
            >
              {showBreakdown ? '收起分类' : '展开分类'}
            </button>
            <DayCalculationHelp />
          </div>
          <ReportScroll className="days-summary-scroll">
            <table>
              <thead>
                <tr>
                  {dayColumns.map((i) => (
                    <th key={i}>{String(reports.dayRows[0][i])}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleEmployees.map((employee) => {
                  const row = reports.dayRows.slice(1, -1)
                    .find((item) => item[0] === employee.id)!
                  return (
                    <tr key={employee.id}>
                      {dayColumns.map((i) => (
                        <td key={i}>{String(row[i] ?? '')}</td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>当前筛选合计</td>
                  {dayColumns.filter((i) => i >= 3).map((i) => (
                    <td key={i}>
                      {String(filteredReports.dayRows.at(-1)![i] ?? '')}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </ReportScroll>
          <div className="review-table-pagination">
            <span>共 {employees.length} 人</span>
            <div className="review-employee-pages">
              <button className="secondary" disabled={!currentPage}
                onClick={() => setPage(currentPage - 1)}>
                ‹ 上一页
              </button>
              <span>{currentPage + 1}</span>
              <button className="secondary"
                disabled={(currentPage + 1) * pageSize >= employees.length}
                onClick={() => setPage(currentPage + 1)}>
                下一页 ›
              </button>
            </div>
          </div>
        </>
      )}
      {tab === 'hours' && (
        <>
          <div className="hours-view-options" role="group" aria-label="工时表显示选项">
            <button
              className="secondary"
              aria-pressed={showBreakdown}
              onClick={() => setShowBreakdown(!showBreakdown)}
            >
              {showBreakdown ? '收起分类' : '展开分类'}
            </button>
            <button
              className="secondary"
              aria-expanded={showExplanation}
              onClick={() => setShowExplanation(!showExplanation)}
            >
              口径说明
            </button>
          </div>
          {showExplanation && (
            <div className="hours-explanation">
              <strong>工时口径</strong>
              <p>{hoursExplanation}</p>
              <button
                className="review-view-link"
                onClick={() => setShowExplanation(false)}
              >
                收起说明
              </button>
            </div>
          )}
          <ReportScroll
            className={
              'hours-summary-scroll' + (showBreakdown ? ' hours-expanded' : '')
            }
          >
            <table>
              <thead>
                <tr>
                  {summaryColumns.map((i) => (
                    <th key={i}>{summaryHeading(reports.summaryRows[0][i])}</th>
                  ))}
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleEmployees.map((employee) => {
                  const row = reports.summaryRows
                    .slice(1, -1)
                    .find((row) => String(row[0]) === employee.id)!
                  return (
                    <tr key={employee.id}>
                      {summaryColumns.map((i) => {
                        const cell = row[i]
                        return (
                          <td key={i}>
                            {i === 11 ? (
                              <span
                                className={
                                  cell === '汇总未完整'
                                    ? 'hours-status incomplete'
                                    : 'hours-status complete'
                                }
                              >
                                {String(cell)}
                              </span>
                            ) : i >= 8 && i <= 10 && Number(cell) > 0 ? (
                              <span
                                className={
                                  i === 10
                                    ? 'hours-status incomplete'
                                    : 'hours-status exception'
                                }
                              >
                                {String(cell)}
                              </span>
                            ) : (
                              String(cell ?? '')
                            )}
                          </td>
                        )
                      })}
                      <td>
                        <button
                          className="review-view-link"
                          onClick={() =>
                            onSelect(
                              results.find(
                                (d) => d.employee === employee.id && match(d)
                              )!
                            )
                          }
                        >
                          查看明细
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  {summaryColumns.map((i) => (
                    <td key={i}>
                      {i === 0
                        ? '当前筛选合计'
                        : i === 1
                          ? employees.length + ' 人'
                          : i === 11
                            ? filteredTotals[i] === '汇总未完整'
                              ? '含待核对'
                              : '已计算'
                            : String(filteredTotals[i] ?? '')}
                    </td>
                  ))}
                  <td />
                </tr>
              </tfoot>
            </table>
          </ReportScroll>
          <p className="review-table-guide hours-total-note">
            合计统计当前筛选的全部员工，包含分页外记录；按员工日期统计待核对天数。导出仍为本月全部员工。
          </p>
          <div className="review-table-pagination">
            <span>
              共 {employees.length} 人 · 显示{' '}
              {employees.length ? currentPage * pageSize + 1 : 0}–
              {Math.min((currentPage + 1) * pageSize, employees.length)} 人
            </span>
            <div className="review-employee-pages">
              <button
                className="secondary"
                disabled={!currentPage}
                onClick={() => setPage(currentPage - 1)}
              >
                ‹ 上一页
              </button>
              <span>{currentPage + 1}</span>
              <button
                className="secondary"
                disabled={(currentPage + 1) * pageSize >= employees.length}
                onClick={() => setPage(currentPage + 1)}
              >
                下一页 ›
              </button>
            </div>
          </div>
        </>
      )}
      {!employees.length && (
        <p role="status">没有符合筛选条件的员工，请调整搜索或筛选条件。</p>
      )}
      <div className="review-legend-line">
        <div className="symbol-legend">
          <span>
            {tab === 'monthly' ? (
              <b className="pending pending-review-badge">
                {workspace.symbols['休息']}
                <PendingReviewIcon />
              </b>
            ) : (
              <b className="pending">{workspace.symbols['休息']}·待审</b>
            )}{' '}
            休息日有卡待审核
          </span>
          {(
            [
              '正常',
              '休息',
              '请假',
              '年假',
              '调休',
              '外出',
              '迟到',
              '早退',
              '缺卡',
            ] as const
          ).map((s) => (
            <span key={s}>
              <b
                className={
                  s === '迟到' || s === '早退'
                    ? 'exception'
                    : s === '缺卡'
                      ? 'pending' +
                        (tab === 'monthly' ? ' pending-review-badge' : '')
                      : s === '休息'
                        ? 'rest'
                        : ['请假', '年假', '调休', '外出'].includes(s)
                          ? 'leave'
                          : 'normal'
                }
              >
                {workspace.symbols[s]}
                {s === '缺卡' && tab === 'monthly' && <PendingReviewIcon />}
              </b>{' '}
              {attendanceLabel(s)}
            </span>
          ))}
        </div>
        <details className="review-symbol-settings">
          <summary>
            <ReviewIcon name="settings" />
            符号设置
          </summary>
          <div className="review-symbol-popup">
            <h3>符号设置</h3>
            <p className="muted">仅改变展示，不改变计算；所有状态均会保留。</p>
            <div className="symbol-editor">
              {statusLabels.map((s) => (
                <label key={s}>
                  {attendanceLabel(s)}
                  <input
                    disabled={busy || symbolSaving}
                    maxLength={8}
                    value={symbolDraft[s]}
                    onChange={(e) =>
                      setSymbolDraft({ ...symbolDraft, [s]: e.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            <div className="button-row">
              <button
                disabled={busy || symbolSaving}
                onClick={async () => {
                  if (symbolSaving) return
                  setSymbolMessage('')
                  if (statusLabels.some((s) => !symbolDraft[s].trim())) {
                    setSymbolError('每种状态都需要填写符号。')
                    return
                  }
                  setSymbolSaving(true)
                  setSymbolError('')
                  try {
                    await onChange({
                      ...workspace,
                      symbols: { ...symbolDraft },
                    })
                    setSymbolMessage('符号已保存，展示与导出已更新。')
                  } catch (cause) {
                    setSymbolError(
                      cause instanceof Error
                        ? cause.message
                        : '保存失败，填写内容已保留。'
                    )
                  } finally {
                    setSymbolSaving(false)
                  }
                }}
              >
                {symbolSaving ? '正在保存…' : '保存符号'}
              </button>
              <button
                disabled={busy || symbolSaving}
                className="secondary"
                onClick={() => setSymbolDraft({ ...defaultSymbols })}
              >
                恢复默认符号
              </button>
            </div>
            {symbolMessage && (
              <p role="status" className="record-save-success">
                {symbolMessage}
              </p>
            )}
            {symbolError && <p role="alert">{symbolError}</p>}
          </div>
        </details>
      </div>
      <p className="review-table-guide">
        * 表示部分时段登记。待核对天数按日期去重，同一天上下午都有问题仍计 1
        天。
      </p>
    </section>
  )
}
