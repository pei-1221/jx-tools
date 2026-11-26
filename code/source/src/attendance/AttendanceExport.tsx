import { useState } from 'react'
import { DataPreview } from '../DataPreview'
import { MonthlySessions } from './MonthlySessions'
import { monthDates } from '../domain/attendance-workbench/time'
import { attendanceExportName } from '../domain/attendance-export'
import { summaryColumnIndices, summaryHeading } from './presentation'
import type { makeAttendanceReports } from '../domain/attendance-workbench/reports'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  DayResult,
} from '../domain/attendance-workbench/types'
import type { ExportTable } from '../domain/spreadsheet'
/** 预览考勤报表并收集导出选项。 */
export function AttendanceExport({
  source,
  results,
  month,
  reports,
  workspace,
  busy,
  saving,
  onBack,
  onExport,
}: {
  source: AttendanceSource
  results: DayResult[]
  month: string
  reports: ReturnType<typeof makeAttendanceReports>
  workspace: AttendanceWorkspace
  busy: boolean
  saving: boolean
  onBack: () => void
  onExport: (
    sheets: ExportTable[],
    draft: boolean,
    name?: string
  ) => Promise<void>
}) {
  const [tab, setTab] = useState<'monthly' | 'days' | 'hours'>('monthly'),
    [name, setName] = useState(
      attendanceExportName(undefined, month, reports.draft)
    ),
    [downloading, setDownloading] = useState(false),
    [message, setMessage] = useState(''),
    [failure, setFailure] = useState('')
  let nameError = ''
  try {
    attendanceExportName(name, month, reports.draft)
  } catch (c) {
    nameError = c instanceof Error ? c.message : '请检查文件名。'
  }
  const pending = results.filter(/* 只列仍需人工核对的记录。 */ (d) => d.pending).length,
    columns = summaryColumnIndices(reports.summaryRows[0])
  const preview =
    tab === 'monthly'
      ? reports.monthlyRows
      : tab === 'days' ? reports.dayRows : reports.summaryRows.map(/* 转换 summaryRows 中的每一项，转换各项数据。 */ (row, index) =>
          columns.map(/* 转换 列 中的每一项，按索引等于0选择对应结果。 */ (col) =>
            index === 0 ? summaryHeading(row[col]) : row[col]
          )
        )
  /** 校验导出名称并提交选定报表。 */
  async function download() {
    if (downloading || busy || saving || nameError) return
    setDownloading(true)
    setFailure('')
    setMessage('')
    try {
      await onExport(
        reports.reportSheets,
        reports.draft,
        attendanceExportName(name, month, reports.draft)
      )
      setMessage(workspace.roster?'请确认领取本批考勤报表。':'已发起文件下载，请在浏览器下载列表查看。')
    } catch (c) {
      setFailure(c instanceof Error ? c.message : '导出失败，请重试。')
    } finally {
      setDownloading(false)
    }
  }
  const button = (
    <button
      disabled={busy || saving || downloading || !!nameError}
      onClick={/* 点击时，校验导出名称并提交选定报表。 */ () => void download()}
    >
      {downloading
        ? '正在生成…'
        : `↓ 下载 XLSX${reports.draft ? ' · 核对稿' : ''}`}
    </button>
  )
  return (
    <div className="attendance-export-page">
      <div className="export-layout">
        <section className="card export-preview">
          <div className="attendance-tabs">
            {(['monthly', 'days', 'hours'] as const).map(/* 按月报、天数或工时类别切换导出预览。 */ (t) => (
              <button
                role="tab"
                aria-selected={tab === t}
                className={tab === t ? 'selected' : 'secondary'}
                key={t}
                onClick={/* 点击时，更新页签。 */ () => setTab(t)}
              >
                {t === 'monthly' ? '考勤明细' : t === 'days' ? '天数统计' : '工时表'}
              </button>
            ))}
            <small>四张工作表 · 本月全部员工</small>
          </div>
          <div className="export-report-title">
            <div>
              <h2>JX 月度{tab === 'monthly' ? '考勤明细' : tab === 'days' ? '天数统计' : '工时汇总'}</h2>
              <p>
                {month.replace('-', '年')}月 · 共 {source.employees.length} 人 ·{' '}
                {tab === 'monthly'
                  ? '按班次时段显示'
                  : '认可工作与休假分别统计'}
              </p>
            </div>
            <span
              className={
                reports.draft
                  ? 'hours-status incomplete'
                  : 'hours-status complete'
              }
            >
              {reports.draft ? '核对稿' : '计算结果'}
            </span>
          </div>
          {tab === 'monthly' ? (
            <MonthlySessions
              employees={source.employees}
              dates={monthDates(month)}
              results={results}
              workspace={workspace}
              busy={false}
              readOnly
              onSelect={/* 导出预览为只读，选中行不会改写考勤核对状态。 */ () => undefined}
            />
          ) : (
            <DataPreview rows={preview} pageSize={20} />
          )}
          <p className="export-report-foot">
            导出同时保留：计算规则、符号说明、分时段工时、原始来源与补充记录。
            <br />
            完整逐日明细和分类列在导出工作簿中保留；预览不缩小导出范围。
          </p>
        </section>
        <aside className="export-options-column">
          <section className="card export-settings">
            <h2>导出前检查</h2>
            <section className="export-check-summary" aria-label="导出检查摘要">
              <dl>
                <div>
                  <dt>月份</dt>
                  <dd>{month}</dd>
                </div>
                <div>
                  <dt>导出范围</dt>
                  <dd>本月全部</dd>
                </div>
                <div>
                  <dt>员工</dt>
                  <dd>{source.employees.length} 人</dd>
                </div>
                <div>
                  <dt>待核对</dt>
                  <dd>{pending} 人日</dd>
                </div>
              </dl>
              <div
                className={
                  'export-result-notice ' +
                  (reports.draft ? 'draft' : 'complete')
                }
              >
                <strong>
                  {reports.draft ? '当前为核对稿' : '当前没有待核对事项'}
                </strong>
                <small>
                  {reports.draft
                    ? '仍有待核对事项，文件保留对应标记，不自动补满工时。'
                    : '请按本单位流程复核后使用。'}
                </small>
                <button className="secondary" onClick={onBack}>
                  返回核对 ›
                </button>
              </div>
            </section>
            <label>
              文件名称
              <input
                aria-label="导出文件名称"
                value={name}
                onChange={/* 输入或选择改变时，更新名称，更新message为“”。 */ (e) => {
                  setName(e.target.value)
                  setMessage('')
                }}
                disabled={downloading || busy}
              />
            </label>
            {!nameError && (
              <p className="rule-help">
                实际文件名：{attendanceExportName(name, month, reports.draft)}
              </p>
            )}
            {reports.draft && (
              <p className="rule-help">
                存在待核对项时，实际下载名称自动保留“核对稿”标识。
              </p>
            )}
            {nameError && (
              <p role="alert" className="rule-error">
                {nameError}
              </p>
            )}
            <dl>
              <div>
                <dt>文件格式</dt>
                <dd>Excel 工作簿 · XLSX</dd>
              </div>
              <div>
                <dt>导出范围</dt>
                <dd>本月全部员工 · {source.employees.length} 人</dd>
              </div>
            </dl>
            <p className="rule-help">
              包含使用说明、考勤明细、工时与天数统计。
            </p>
            <div className="export-included">
              <b>✓</b>
              <div>
                考勤明细
                <small>
                  {workspace.roster?'按员工班次展示':workspace.rules.mode === 'four' ? '上下午状态' : '全天状态'}
                  、休假与异常符号
                </small>
              </div>
            </div>
            <div className="export-included">
              <b>✓</b>
              <div>
                工时表<small>月度汇总、逐日分时段工时与依据</small>
              </div>
            </div>
            <div className="export-included">
              <b>✓</b>
              <div>天数统计<small>半天制分类与待确认半天</small></div>
            </div>
            {button}
            <p className="rule-help">文件下载到本设备，不上传服务器。</p>
            {message && (
              <p role="status" className="record-save-success">
                {message}
              </p>
            )}
            {failure && (
              <p role="alert" className="rule-error">
                {failure}
              </p>
            )}
          </section>
        </aside>
      </div>
      <div className="review-export-bar">
        <span className="review-save-state">
          {saving ? '正在保存…' : '✓ 已保存在本设备'} ·{' '}
          {reports.draft ? '核对稿' : '请复核后使用'}
        </span>
        <div className="review-export-actions">
          <button className="secondary" onClick={onBack}>
            返回核对与补充
          </button>
          {button}
        </div>
      </div>
    </div>
  )
}
