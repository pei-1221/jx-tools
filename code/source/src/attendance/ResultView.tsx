import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { PendingReviewIcon, ReviewIcon } from './ReviewIcon'
import { MetricTable } from './MetricTable'
import { MonthlySessions } from './MonthlySessions'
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
/** 展示月度明细、天数统计和工时结果。 */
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
    [symbolMessage, setSymbolMessage] = useState('')
  const reports = makeAttendanceReports(source, results, month, workspace)
  /** 判断员工日结果是否符合当前异常或状态筛选。 */
  const match = (d: DayResult) =>
    filter === 'all' ||
    (filter === 'pending'
      ? d.pending
      : filter === 'late'
        ? d.statuses.some(/* 检查是否存在满足“s等于“迟到”或s等于“早退””的记录。 */ (s) => s === '迟到' || s === '早退')
        : d.statuses.some(/* 检查是否存在满足“['请假', '年假', '调休', '病假', '事假', '其他假']包含s”的记录。 */ (s) =>
            ['请假', '年假', '调休', '病假', '事假', '其他假'].includes(s)
          ))
  const employees = source.employees.filter(
    /** 筛出与当前显示条件或搜索内容相符的员工。 */
    (e) =>
      (!department || e.department === department) &&
      [e.id, e.name, e.department].join(' ').includes(search) &&
      results.some(/* 检查是否存在满足“员工等于标识且match(d)”的记录。 */ (d) => d.employee === e.id && match(d))
  )
  const included = new Set(employees.map(/* 转换 员工 中的每一项，取出员工的标识。 */ (employee) => employee.id))
  const filteredReports = makeAttendanceReports(
    { ...source, employees },
    results.filter(/* 保留满足“included包含当天结果的员工”的记录。 */ (day) => included.has(day.employee)),
    month,
    workspace
  )
  const dates = [...new Set(results.map(/* 转换 results 中的每一项，取出日期。 */ (d) => d.date))]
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
    /** 定位首个满足“员工的标识等于selectedKey?.split('|')[0]”的记录位置。 */
    (employee) => employee.id === selectedKey?.split('|')[0]
  )
  useEffect(/* 同步组件与外部状态，更新页码。 */ () => {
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
          onClick={/* 点击时，通知调用方执行 onTab。 */ () => onTab('monthly')}
        >
          月度考勤明细
        </button>
        <button role="tab" aria-selected={tab === 'days'}
          className={tab === 'days' ? 'selected' : 'secondary'} onClick={/* 点击时，通知调用方执行 onTab。 */ () => onTab('days')}>
          天数统计
        </button>
        <button
          role="tab"
          aria-selected={tab === 'hours'}
          className={tab === 'hours' ? 'selected' : 'secondary'}
          onClick={/* 点击时，通知调用方执行 onTab。 */ () => onTab('hours')}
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
          ? workspace.roster ? '按员工实际班次展示全天或上下午，点击状态可核对打卡依据。' : workspace.rules.mode === 'four'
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
            onChange={/* 输入或选择改变时，更新search，更新页码为0。 */ (e) => {
              setSearch(e.target.value)
              setPage(0)
            }}
          />
        </label>
        <label className="review-department">
          <span className="sr-only">部门</span>
          <select
            value={department}
            onChange={/* 输入或选择改变时，更新department，更新页码为0。 */ (e) => {
              setDepartment(e.target.value)
              setPage(0)
            }}
          >
            <option value="">部门：全部</option>
            {[
              ...new Set(
                source.employees.map(/* 转换 来源的员工 中的每一项，取出department。 */ (e) => e.department).filter(Boolean)
              ),
            ].map(/* 显示当前可用的报表页签。 */ (d) => (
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
          ].map(/* 显示筛选条件及当前选中状态。 */ ([key, label]) => (
            <button
              key={key}
              className={filter === key ? 'active' : 'secondary'}
              aria-pressed={filter === key}
              onClick={/* 点击时，更新筛选条件，更新页码为0。 */ () => {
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
            onChange={/* 输入或选择改变时，更新pageSize，更新页码为0。 */ (e) => {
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
                onClick={/* 点击时，更新页码。 */ () => setPage(currentPage - 1)}
              >
                ‹ 上一页
              </button>
              <span>{currentPage + 1}</span>
              <button
                className="secondary"
                disabled={(currentPage + 1) * pageSize >= employees.length}
                onClick={/* 点击时，更新页码。 */ () => setPage(currentPage + 1)}
              >
                下一页 ›
              </button>
            </div>
          </div>
        </>
      )}
      {tab === 'days' && (
        <>
          <MetricTable kind="days" report={reports.dayMetrics} filtered={filteredReports.dayMetrics} employeeIds={visibleEmployees.map(/* 转换 visibleEmployees 中的每一项，取出标识。 */ e => e.id)} />
          <div className="review-table-pagination">
            <span>共 {employees.length} 人</span>
            <div className="review-employee-pages">
              <button className="secondary" disabled={!currentPage}
                onClick={/* 点击时，更新页码。 */ () => setPage(currentPage - 1)}>
                ‹ 上一页
              </button>
              <span>{currentPage + 1}</span>
              <button className="secondary"
                disabled={(currentPage + 1) * pageSize >= employees.length}
                onClick={/* 点击时，更新页码。 */ () => setPage(currentPage + 1)}>
                下一页 ›
              </button>
            </div>
          </div>
        </>
      )}
      {tab === 'hours' && (
        <>
          <MetricTable kind="hours" report={reports.hourMetrics} filtered={filteredReports.hourMetrics} employeeIds={visibleEmployees.map(/* 转换 visibleEmployees 中的每一项，取出标识。 */ e => e.id)} onSelect={/* 选定条目时，通知调用方执行 onSelect。 */ id => onSelect(results.find(/* 查找首个满足“员工等于标识且match(d)”的记录。 */ d => d.employee === id && match(d))!)} />
          <p className="review-table-guide hours-total-note">
            合计统计当前筛选的全部员工，包含分页外记录。导出仍为本月全部员工。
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
                onClick={/* 点击时，更新页码。 */ () => setPage(currentPage - 1)}
              >
                ‹ 上一页
              </button>
              <span>{currentPage + 1}</span>
              <button
                className="secondary"
                disabled={(currentPage + 1) * pageSize >= employees.length}
                onClick={/* 点击时，更新页码。 */ () => setPage(currentPage + 1)}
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
          ).map(/* 给每种考勤状态显示其当前配置的符号和视觉提示。 */ (s) => (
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
              {statusLabels.map(/* 转换 statusLabels 中的每一项，生成带标签的控件。 */ (s) => (
                <label key={s}>
                  {attendanceLabel(s)}
                  <input
                    disabled={busy || symbolSaving}
                    maxLength={8}
                    value={symbolDraft[s]}
                    onChange={/* 输入或选择改变时，更新symbolDraft。 */ (e) =>
                      setSymbolDraft({ ...symbolDraft, [s]: e.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            <div className="button-row">
              <button
                disabled={busy || symbolSaving}
                onClick={/* 校验每个状态都有符号，再保存设置并反馈结果。 */ async () => {
                  if (symbolSaving) return
                  setSymbolMessage('')
                  if (statusLabels.some(/* 检查是否存在满足“不满足“symbolDraft[s].trim()””的记录。 */ (s) => !symbolDraft[s].trim())) {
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
                onClick={/* 点击时，更新symbolDraft。 */ () => setSymbolDraft({ ...defaultSymbols })}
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
