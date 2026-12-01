import type { ReactNode } from 'react'
import { RosterDialog } from './membership/RosterDialog'
import { AttendanceReuse } from './membership/AttendanceReuse'
import { useAccount } from './account/context'
import { accountsEnabled } from './account/client'
import './attendance/overview.css'
import { useMemo, useRef, useState } from 'react'
import { ImportOverview } from './attendance/ImportOverview'
import { SaveReceipt } from './attendance/SaveReceipt'
import { describeDayChange } from './attendance/save-receipt'
import type { DayChange } from './attendance/save-receipt'
import { BulkPanel } from './attendance/BulkPanel'
import { AttendanceFileStrip } from './attendance/AttendanceFileStrip'
import { AttendanceSummary } from './attendance/AttendanceSummary'
import { AttendanceExport } from './attendance/AttendanceExport'
import type { ExportTable } from './domain/spreadsheet'
import { syncGlobalSchedule } from './domain/attendance-workbench/roster'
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

/** 把导入结果、规则编辑、打卡核对与导出连接到当前考勤项目。 */
export function Attendance({
  input,
  projectId,
  fileName,
  saving,
  onReplace,
  projectPanel,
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
  projectPanel: ReactNode
  state: AttendanceState
  busy: boolean
  onConfig: (patch: Partial<AttendanceConfig>) => void
  onWorkspace: (w: AttendanceWorkspace) => void
  onSaveWorkspace: (
    w: AttendanceWorkspace,
    kind: AttendanceSaveKind
  ) => Promise<void>
  onCalculate: (workbench?:AttendanceWorkspace) => Promise<void>
  onExport: (
    sheets: ExportTable[],
    draft: boolean,
    name?: string
  ) => Promise<void>
  onClean: () => void
}) {
  const blocks = isBlockSheet(input.rows)
  const workspace = state.workbench ?? defaultWorkspace(blocks)
  const [showReuse, setShowReuse]=useState(!!workspace.roster)
  const monthField = useRef<HTMLInputElement>(null)
  const [requestedStep, setStep] = useState(state.calculated && state.workbench ? 2 : 0),
    [selectedKey, setSelectedKey] = useState('')
  const [claimRequest,setClaimRequest]=useState<{sheets:ExportTable[];draft:boolean;name?:string;workspace:AttendanceWorkspace}>()
  const exporting=useRef(false)
  const [claimBusy,setClaimBusy]=useState(false)
  /** 复用仅在领取结果时确认权益，普通考勤保留原导出入口。 */
  async function exportSheets(sheets:ExportTable[],draft:boolean,name?:string){
    if(workspace.roster){setExportError('');setClaimRequest({sheets,draft,name,workspace});return}
    await onExport(sheets,draft,name)
  }
  const [reportTab, setReportTab] = useState<'monthly' | 'days' | 'hours'>('monthly')
  const [selectedSession, setSelectedSession] = useState<number | undefined>()
  const [hoursOpen, setHoursOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [exportError, setExportError] = useState('')
  const [receipt, setReceipt] = useState<DayChange[]>([])
  const read = useMemo(/* 按依赖缓存计算结果，识别考勤人员、日期、打卡证据与源表位置。 */ () => {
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
  const calculated = useMemo(/* 按依赖缓存计算结果，组合班次、打卡和补充记录计算工作台结果，创建与当前源表类型匹配的初始工作区。 */ () => {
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
  const importReady = !!source && !source.issues.length && source.employees.length > 0
  const step = importReady ? requestedStep : 0
  /** 两个确认入口共用导入校验，已保存项目也须有可用数据源。 */
  const {user: accountUser} = useAccount()
  const [inspectRules,setInspectRules] = useState(false)
  function openRules() {
    if (!importReady) {
      monthField.current?.focus()
      return
    }
    if (!state.workbench) onWorkspace(workspace)
    setShowReuse(!!workspace.roster)
    setStep(1)
  }
  const firstPending = results?.find(/* 查找首个满足“待处理”的记录。 */ (d) => d.pending)
  const selected =
    results?.find(/* 查找首个满足“d.employee + '|' + d.date等于selectedKey”的记录。 */ (d) => d.employee + '|' + d.date === selectedKey) ??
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
  /** 应用工作台变更并通知上层更新当前状态。 */
  const change = (w: AttendanceWorkspace) => {
    if (selected) setSelectedKey(selected.employee + '|' + selected.date)
    onWorkspace(w)
  }
  /** 保存补充记录并比较受影响日期的结果，生成保存回执。 */
  const saveRecords = async (w: AttendanceWorkspace) => {
    if (selected) setSelectedKey(selected.employee + '|' + selected.date)
    setReceipt([])
    const after =
      source && results ? calculateWorkbench(source, state.config.month, w) : []
    const touched = new Set(
      [...workspace.supplements, ...w.supplements]
        .filter(
          /** 筛出新增、修改或撤销的补充登记，缩小重算前后的核对范围。 */
          (note) =>
            JSON.stringify(
              workspace.supplements.find(/* 查找首个满足“标识等于备注的标识”的记录。 */ (n) => n.id === note.id)
            ) !== JSON.stringify(w.supplements.find(/* 查找首个满足“标识等于备注的标识”的记录。 */ (n) => n.id === note.id))
        )
        .map(/* 按员工与日期归集同一天的多次改动。 */ (note) => note.employee + '|' + note.date)
    )
    const changes = after
      .filter(/* 保留满足“touched包含day.employee + '|' + day.date”的记录。 */ (day) => touched.has(day.employee + '|' + day.date))
      .map(/* 比较该员工当天的前后结果，形成保存回执。 */ (day) =>
        describeDayChange(
          results!.find(
            /** 按工号和日期关联同一天的计算结果。 */
            (old) => old.employee === day.employee && old.date === day.date
          )!,
          day,
          source!.employees.find(/* 按当天结果中的工号关联员工档案。 */ (e) => e.id === day.employee)!.name
        )
      )
    await onSaveWorkspace(w, 'records')
    setReceipt(changes)
  }
  /** 只保存当前工作区的考勤符号设置。 */
  const saveSymbols = (w: AttendanceWorkspace) => onSaveWorkspace(w, 'symbols')
  /** 选择要核对的员工日期和班段。 */
  const choose = (d: DayResult, session?: number) => {
    setReceipt([])
    setSelectedKey(d.employee + '|' + d.date)
    setSelectedSession(session)
    setHoursOpen(true)
  }
  /** 生成源表字段与考勤字段的映射控件。 */
  const mapping = (
    key: keyof Omit<AttendanceMapping, 'shape'>,
    title: string
  ) => (
    <label key={key}>
      {title}
      <select
        value={state.config.mapping[key]}
        disabled={busy}
        onChange={/* 输入或选择改变时，通知调用方执行 onConfig。 */ (e) =>
          onConfig({
            mapping: { ...state.config.mapping, [key]: Number(e.target.value) },
          })
        }
      >
        <option value={-1}>请选择／时间已含日期</option>
        {(input.rows[0] ?? []).map(/* 以源表列名和实际列号生成字段映射选项。 */ (c, i) => (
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
          /** 按计算进度启用对应步骤，首次计算前限制进入结果核对页。 */
          (label, i) => (
            <button
              key={label}
              className={step === i ? 'selected' : 'secondary'}
              disabled={busy || (i > 1 && (!results || (step===1 && showReuse)))}
              aria-current={step === i ? 'step' : undefined}
              onClick={i === 1 ? openRules : /* 切换到选中的考勤步骤。 */ () => setStep(i)}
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
              ref={monthField}
              type="month"
              required
              disabled={busy}
              value={state.config.month}
              onChange={/* 输入或选择改变时，通知调用方执行 onConfig。 */ (e) => onConfig({ month: e.target.value })}
            />
          </label>
          {!blocks && (
            <div className="configuration-row">
              <label>
                数据结构
                <select
                  value={state.config.mapping.shape}
                  disabled={busy}
                  onChange={/* 输入或选择改变时，通知调用方执行 onConfig。 */ (e) =>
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
                  disabled={busy || !importReady}
                  onClick={openRules}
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
          projectPanel={projectPanel}
          onRules={step >= 2 && accountUser && accountsEnabled && import.meta.env.VITE_MEMBERSHIP_PREVIEW==='1' ? ()=>setInspectRules(true) : openRules}
        />
      )}
      {inspectRules && accountUser && step >= 2 && source && <AttendanceReuse inspect closeInspector={()=>setInspectRules(false)} source={source} workspace={workspace} month={state.config.month}
        disabled={busy||saving} onPreview={()=>{}} onApply={onCalculate}/>}
      {import.meta.env.VITE_MEMBERSHIP_PREVIEW === '1' && accountsEnabled && source && step === 1 &&
        <AttendanceReuse key={JSON.stringify([projectId,input.id,state.config.month])} source={source} workspace={workspace} month={state.config.month}
          onSaveCurrent={change} onPreview={setShowReuse} disabled={busy||saving||!importReady} onApply={async w=>{await onCalculate(w);setStep(2)}} />}
      {step === 1 && !(import.meta.env.VITE_MEMBERSHIP_PREVIEW === '1' && accountsEnabled && showReuse) && (
        <RuleEditor
          workspace={workspace}
          month={state.config.month}
          disabled={busy || !source || !!source.issues.length}
          saving={saving}
          onChange={next => change(syncGlobalSchedule({...next,rules:workspace.rules}, next.rules))}
          onBack={/* 返回时，更新步骤为0。 */ () => setStep(0)}
          onCalculate={/* 响应 onCalculate，执行操作并在成功、失败或取消时记录对应结果，记录已到达的流程步骤。 */ async () => {
            await onCalculate(accountUser && workspace.roster ? workspace : workspace.roster ? {...workspace,roster:undefined} : undefined)
            setStep(2)
          }}
        />
      )}
      {calculated.error && (
        <p role="alert">
          {calculated.error}{' '}
          <button className="secondary" onClick={/* 点击时，更新步骤为1。 */ () => setStep(1)}>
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
              onClick={/* 点击时，通知调用方执行 onCalculate。 */ () => {
                void onCalculate().catch(/* 发生异常时，更新exportError。 */ (c) =>
                  setExportError(c instanceof Error ? c.message : '计算失败')
                )
              }}
            >
              重新计算考勤
            </button>
            <button className="secondary" onClick={/* 点击时，更新步骤为1。 */ () => setStep(1)}>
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
                onToggleBulk={/* 响应 onToggleBulk，更新bulkOpen。 */ () => setBulkOpen(/* 按原状态更新 BulkOpen，计算 !open。 */ (open) => !open)}
                onStartReview={
                  !firstPending || busy || saving
                    ? undefined
                    : /* 跳到首个待核对员工日期下的异常班段。 */ () => {
                        const index = firstPending.sessions.findIndex(
                          /** 定位首个满足“会话的待处理”的记录位置。 */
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
                onTab={/* 切换页签时，更新reportTab，更新hoursOpen为假。 */ (tab) => {
                  setReportTab(tab)
                  setHoursOpen(false)
                }}
                onToggleSidebar={/* 响应 onToggleSidebar，更新hoursOpen为真。 */ () => setHoursOpen(true)}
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
                        onClick={/* 点击时，更新步骤为3。 */ () => setStep(3)}
                      >
                        <ReviewIcon name="print" />
                        预览报表
                      </button>
                      <button
                        disabled={busy || !reports || saving}
                        onClick={/* 点击时，通知调用方执行 onExport。 */ () => {
                          if (reports)
                            void exportSheets(reports.reportSheets, reports.draft).catch(
                              /** 发生异常时，更新exportError。 */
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
              onClose={/* 窗口关闭后，更新hoursOpen为假。 */ () => setHoursOpen(false)}
              source={source}
              results={results}
              selected={selected}
              activeSession={selectedSession}
              workspace={workspace}
              month={state.config.month}
              busy={busy}
              onChange={saveRecords}
              receipt={receipt}
              onNext={/* 跳过当前员工日期，定位下一笔待核对记录，并清除旧回执。 */ () => {
                const next = results.find(
                  /** 寻找当前员工日期之外仍需核对的日期。 */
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
          onBack={/* 返回时，更新步骤为2。 */ () => setStep(2)}
          onExport={exportSheets}
        />
      )}
      {claimRequest&&claimRequest.workspace===workspace&&step>=2&&<RosterDialog title="领取本批考勤报表" close={()=>setClaimRequest(undefined)} busy={claimBusy}><p>考勤月卡或全模块会员有效期内可不限次领取。其他情况先用考勤试用，再用历史考勤次包，每批 1 次。原任务再次领取免费。</p><button disabled={claimBusy} onClick={async()=>{
        if(exporting.current)return
        exporting.current=true;setClaimBusy(true)
        try{await onExport(claimRequest.sheets,claimRequest.draft,claimRequest.name);setClaimRequest(undefined);setExportError('')}
        catch(e){setExportError(e instanceof Error?e.message:'领取失败，请重试。')}
        finally{exporting.current=false;setClaimBusy(false)}
      }}>领取 XLSX</button> <button disabled={claimBusy} className="secondary" onClick={()=>setClaimRequest(undefined)}>取消</button>{exportError&&<p role="alert">{exportError}</p>}</RosterDialog>}
      {!claimRequest && exportError && <p role="alert">{exportError}</p>}
    </section>
  )
}
