import { recordStage, trackOperation } from './operations/client'
import './attendance/overview.css'
import { useMemo, useState } from 'react'
import { ImportOverview } from './attendance/ImportOverview'
import { SaveReceipt } from './attendance/SaveReceipt'
import { describeDayChange } from './attendance/save-receipt'
import type { DayChange } from './attendance/save-receipt'
import { BulkPanel } from './attendance/BulkPanel'
import { AttendanceFileStrip } from './attendance/AttendanceFileStrip'
import { AttendanceSummary } from './attendance/AttendanceSummary'
import { AttendanceExport } from './attendance/AttendanceExport'
import type { ExportTable } from './domain/spreadsheet'
import { RuleEditor } from './attendance/RuleEditor'
import { RecordsPanel } from './attendance/RecordsPanel'
import { ResultView } from './attendance/ResultView'
import { ReviewIcon } from './attendance/ReviewIcon'
import { HoursDrawer } from './attendance/HoursDrawer'
import type { AttendanceSaveKind } from './domain/attendance-project'
import type {
  AttendanceConfig,
  AttendanceMapping,
  AttendanceState,
  DataVersion,
} from './domain/project'
import { defaultWorkspace } from './domain/attendance-workbench/types'
import type {
  AttendanceWorkspace,
  DayResult,
} from './domain/attendance-workbench/types'
import {
  isBlockSheet,
  readAttendanceSource,
} from './domain/attendance-workbench/source'
import { calculateWorkbench } from './domain/attendance-workbench/calculate'
import { makeAttendanceReports } from './domain/attendance-workbench/reports'
import { monthDates } from './domain/attendance-workbench/time'

export function Attendance({
  input,
  projectId,
  fileName,
  saving,
  onReplace,
  onProject,
  state,
  busy,
  onConfig,
  onWorkspace,
  onSaveWorkspace,
  onCalculate,
  onExport,
  onClean,
}: {
  input: DataVersion
  projectId: string
  fileName: string
  saving: boolean
  onReplace: () => void
  onProject: () => void
  state: AttendanceState
  busy: boolean
  onConfig: (patch: Partial<AttendanceConfig>) => void
  onWorkspace: (w: AttendanceWorkspace) => void
  onSaveWorkspace: (
    w: AttendanceWorkspace,
    kind: AttendanceSaveKind
  ) => Promise<void>
  onCalculate: () => Promise<void>
  onExport: (
    sheets: ExportTable[],
    draft: boolean,
    name?: string
  ) => Promise<void>
  onClean: () => void
}) {
  const blocks = isBlockSheet(input.rows)
  const workspace = state.workbench ?? defaultWorkspace(blocks)
  const [step, setStep] = useState(state.calculated && state.workbench ? 2 : 0),
    [selectedKey, setSelectedKey] = useState('')
  const [reportTab, setReportTab] = useState<'monthly' | 'days' | 'hours'>('monthly')
  const [selectedSession, setSelectedSession] = useState<number | undefined>()
  const [hoursOpen, setHoursOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [exportError, setExportError] = useState('')
  const [receipt, setReceipt] = useState<DayChange[]>([])
  const read = useMemo(() => {
    try {
      return {
        source: readAttendanceSource(
          input,
          state.config.month,
          state.config.mapping
        ),
        error: '',
      }
    } catch (c) {
      return {
        source: undefined,
        error: c instanceof Error ? c.message : '读取失败',
      }
    }
  }, [input, state.config.month, state.config.mapping])
  const calculated = useMemo(() => {
    if (!state.calculated || !state.workbench || !read.source)
      return { results: undefined, error: '' }
    try {
      return {
        results: calculateWorkbench(
          read.source,
          state.config.month,
          state.workbench ?? defaultWorkspace(blocks)
        ),
        error: '',
      }
    } catch (c) {
      return {
        results: undefined,
        error: c instanceof Error ? c.message : '计算失败',
      }
    }
  }, [
    read.source,
    state.calculated,
    state.config.month,
    state.workbench,
    blocks,
  ])
  const results = calculated.results,
    source = read.source
  const firstPending = results?.find((d) => d.pending)
  const selected =
    results?.find((d) => d.employee + '|' + d.date === selectedKey) ??
    firstPending ??
    results?.[0]
  const storedSelection = selectedKey
    ? { employee: selectedKey.split('|')[0], date: selectedKey.split('|')[1] }
    : undefined
  const selection =
    selected ??
    storedSelection ??
    (source?.employees.length
      ? {
          employee: source.employees[0].id,
          date: monthDates(state.config.month)[0],
        }
      : undefined)
  const reports =
    source && results
      ? makeAttendanceReports(source, results, state.config.month, workspace)
      : undefined
  const change = (w: AttendanceWorkspace) => {
    if (selected) setSelectedKey(selected.employee + '|' + selected.date)
    onWorkspace(w)
  }
  const saveRecords = async (w: AttendanceWorkspace) => {
    if (selected) setSelectedKey(selected.employee + '|' + selected.date)
    setReceipt([])
    const after =
      source && results ? calculateWorkbench(source, state.config.month, w) : []
    const touched = new Set(
      [...workspace.supplements, ...w.supplements]
        .filter(
          (note) =>
            JSON.stringify(
              workspace.supplements.find((n) => n.id === note.id)
            ) !== JSON.stringify(w.supplements.find((n) => n.id === note.id))
        )
        .map((note) => note.employee + '|' + note.date)
    )
    const changes = after
      .filter((day) => touched.has(day.employee + '|' + day.date))
      .map((day) =>
        describeDayChange(
          results!.find(
            (old) => old.employee === day.employee && old.date === day.date
          )!,
          day,
          source!.employees.find((e) => e.id === day.employee)!.name
        )
      )
    await trackOperation('review', () => onSaveWorkspace(w, 'records'))
    setReceipt(changes)
  }
  const saveSymbols = (w: AttendanceWorkspace) => onSaveWorkspace(w, 'symbols')
  const choose = (d: DayResult, session?: number) => {
    setReceipt([])
    setSelectedKey(d.employee + '|' + d.date)
    setSelectedSession(session)
    setHoursOpen(true)
  }
  const mapping = (
    key: keyof Omit<AttendanceMapping, 'shape'>,
    title: string
  ) => (
    <label key={key}>
      {title}
      <select
        value={state.config.mapping[key]}
        disabled={busy}
        onChange={(e) =>
          onConfig({
            mapping: { ...state.config.mapping, [key]: Number(e.target.value) },
          })
        }
      >
        <option value={-1}>请选择／时间已含日期</option>
        {(input.rows[0] ?? []).map((c, i) => (
          <option key={i} value={i}>
            {String(c ?? '') || '无标题'}（第{i + 1}列）
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <section
      className={`attendance-board attendance-stage-${step} ${step >= 1 ? 'attendance-review-surface' : ''}`}
      aria-label="考勤工作区"
    >
      {state.calculated && !state.workbench && (
        <p className="preview-note">
          旧版考勤结果已保留。新版采用班次内计时，请重新确认规则并计算后使用新报表。
        </p>
      )}
      {(step === 1 || step === 3) && (
        <div className="attendance-stage-heading">
          <h1>{step === 1 ? '确认考勤规则' : '预览并导出'}</h1>
          <p>
            {step === 1
              ? '先确认班次与工作日，其他规则可展开调整。'
              : '核对明细、天数与工时后下载。'}
          </p>
        </div>
      )}
      <nav className="attendance-steps" aria-label="考勤步骤">
        {['导入考勤', '确认规则', '核对与补充', '预览并导出'].map(
          (label, i) => (
            <button
              key={label}
              className={step === i ? 'selected' : 'secondary'}
              disabled={busy || (i > 1 && !results)}
              aria-current={step === i ? 'step' : undefined}
              onClick={() => setStep(i)}
            >
              <b>{i + 1}</b>
              <span>{label}</span>
            </button>
          )
        )}
      </nav>
      {step === 0 && (
        <section className="card">
          <h2>确认数据源与考勤年月</h2>
          <p>
            已选择：{input.sheetName} ·{' '}
            {blocks ? '员工区块月表（试岗格式）' : '通用字段映射'}
          </p>
          <p className="muted">
            员工区块月表支持每格多行、多次打卡。全部原始记录保留，不在导入时去重。源表只有日号，必须确认考勤年月。
          </p>
          <label className="month-picker">
            考勤年月
            <input
              type="month"
              required
              disabled={busy}
              value={state.config.month}
              onChange={(e) => onConfig({ month: e.target.value })}
            />
          </label>
          {!blocks && (
            <div className="configuration-row">
              <label>
                数据结构
                <select
                  value={state.config.mapping.shape}
                  disabled={busy}
                  onChange={(e) =>
                    onConfig({
                      mapping: {
                        ...state.config.mapping,
                        shape: e.target.value as AttendanceMapping['shape'],
                      },
                    })
                  }
                >
                  <option value="punches">逐条打卡记录</option>
                  <option value="daily">每日上下班时间表</option>
                </select>
              </label>
              {mapping('employee', '员工标识列')}
              {mapping('date', '日期列')}
              {state.config.mapping.shape === 'punches' ? (
                mapping('stamp', '打卡时间列')
              ) : (
                <>
                  {mapping('arrival', '上班时间列')}
                  {mapping('departure', '下班时间列')}
                </>
              )}
            </div>
          )}
          {read.error && <p role="alert">{read.error}</p>}
          {source && (
            <>
              <ImportOverview
                input={input}
                source={source}
                month={state.config.month}
                onClean={onClean}
                busy={busy}
              />
              <div className="button-row">
                <button
                  disabled={
                    busy || !!source.issues.length || !source.employees.length
                  }
                  onClick={() => {
                    if (!state.workbench) onWorkspace(workspace)
                    setStep(1)
                  }}
                >
                  下一步：确认规则
                </button>
              </div>
            </>
          )}
        </section>
      )}
      {source && step >= 1 && (
        <AttendanceFileStrip
          fileName={fileName}
          month={state.config.month}
          count={source.employees.length}
          blocks={source.layout === 'blocks'}
          busy={busy || saving}
          onReplace={onReplace}
          onProject={onProject}
          onRules={() => setStep(1)}
        />
      )}
      {step === 1 && (
        <RuleEditor
          workspace={workspace}
          month={state.config.month}
          disabled={busy || !source || !!source.issues.length}
          saving={saving}
          onChange={change}
          onBack={() => setStep(0)}
          onCalculate={async () => {
            await trackOperation('rules', onCalculate)
            recordStage('review')
            setStep(2)
          }}
        />
      )}
      {calculated.error && (
        <p role="alert">
          {calculated.error}{' '}
          <button className="secondary" onClick={() => setStep(1)}>
            检查规则
          </button>
        </p>
      )}
      {step >= 2 && !results && (
        <section className="card">
          <h2>配置或补充记录已变更，请重新计算</h2>
          <p className="muted">
            旧结果版本保留在项目中，当前结果和导出已暂停。
          </p>
          <div className="button-row">
            <button
              disabled={busy || !source || !!source.issues.length}
              onClick={() => {
                void onCalculate().catch((c) =>
                  setExportError(c instanceof Error ? c.message : '计算失败')
                )
              }}
            >
              重新计算考勤
            </button>
            <button className="secondary" onClick={() => setStep(1)}>
              检查规则
            </button>
          </div>
          {selection && source && (
            <RecordsPanel
              key={selection.employee + '|' + selection.date}
              workspace={workspace}
              source={source}
              month={state.config.month}
              employee={selection.employee}
              date={selection.date}
              busy={busy}
              onChange={saveRecords}
            />
          )}
        </section>
      )}
      {results && source && step === 2 && (
        <>
          <div className="review-columns review-wide">
            <div className="review-main-column">
              <AttendanceSummary
                source={source}
                results={results}
                bulkOpen={bulkOpen}
                onToggleBulk={() => setBulkOpen((open) => !open)}
                onStartReview={
                  !firstPending || busy || saving
                    ? undefined
                    : () => {
                        const index = firstPending.sessions.findIndex(
                          (session) => session.pending
                        )
                        choose(firstPending, index < 0 ? undefined : index)
                      }
                }
              />
              {!hoursOpen && <SaveReceipt changes={receipt} />}
              <BulkPanel
                open={bulkOpen}
                binding={{
                  projectId,
                  inputId: input.id,
                  month: state.config.month,
                }}
                source={source}
                results={results}
                workspace={workspace}
                busy={busy || saving}
                onChange={saveRecords}
              />
              <ResultView
                source={source}
                results={results}
                month={state.config.month}
                workspace={workspace}
                onSelect={choose}
                onChange={saveSymbols}
                busy={busy}
                tab={reportTab}
                onTab={(tab) => {
                  setReportTab(tab)
                  setHoursOpen(false)
                }}
                onToggleSidebar={() => setHoursOpen(true)}
                reportActions={
                  <div className="attendance-report-actions">
                    <span
                      className={
                        reports?.draft
                          ? 'review-export-notice'
                          : 'review-export-notice complete'
                      }
                    >
                      <ReviewIcon name={reports?.draft ? 'alert' : 'check'} />
                      {reports?.draft
                        ? '含待核对事项，将导出核对稿。'
                        : '已完成计算，请复核后使用。'}
                    </span>
                    <span className="review-save-state">
                      <ReviewIcon name="check" />
                      {saving ? '正在保存…' : '已保存在本设备'}
                    </span>
                    <div className="review-export-actions">
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => setStep(3)}
                      >
                        <ReviewIcon name="print" />
                        预览报表
                      </button>
                      <button
                        disabled={busy || !reports || saving}
                        onClick={() => {
                          if (reports)
                            void onExport(reports.reportSheets, reports.draft).catch(
                              (c) =>
                                setExportError(
                                  c instanceof Error ? c.message : '导出失败'
                                )
                            )
                        }}
                      >
                        <ReviewIcon name="download" />
                        导出 XLSX
                      </button>
                    </div>
                  </div>
                }
                selectedKey={selected?.employee + '|' + selected?.date}
              />
            </div>
          </div>
          {selected && (
            <HoursDrawer
              open={hoursOpen}
              onClose={() => setHoursOpen(false)}
              source={source}
              results={results}
              selected={selected}
              activeSession={selectedSession}
              workspace={workspace}
              month={state.config.month}
              busy={busy}
              onChange={saveRecords}
              receipt={receipt}
              onNext={() => {
                const next = results.find(
                  (day) =>
                    day.pending &&
                    (day.employee !== selected.employee ||
                      day.date !== selected.date)
                )
                if (next) {
                  setReceipt([])
                  choose(next)
                }
              }}
              onSelect={choose}
              onClean={onClean}
            />
          )}

        </>
      )}
      {results && source && reports && step === 3 && (
        <AttendanceExport
          key={state.config.month + '|' + reports.draft}
          source={source}
          results={results}
          month={state.config.month}
          reports={reports}
          workspace={workspace}
          busy={busy}
          saving={saving}
          onBack={() => setStep(2)}
          onExport={onExport}
        />
      )}
      {exportError && <p role="alert">{exportError}</p>}
    </section>
  )
}
