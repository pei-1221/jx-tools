import { startOperation, trackOperation } from './operations/client'
import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Attendance } from './Attendance'
import { Statistics } from './Statistics'
import { CleaningPanel } from './CleaningPanel'
import { CleaningWorkbench } from './cleaning/CleaningWorkbench'
import { cleaningReviewSource } from './cleaning/reviews'
import { cleaningVersionHistory } from './cleaning/version-history'
import { planCleaningRollback } from './cleaning/rollback'
import {
  saveCleaningPlan,
  executeCleaningPlan,
  restoreCleaningResult,
} from './cleaning/project-actions'
import { DataPreview } from './DataPreview'
import { useLocalProject } from './useLocalProject'
import { attendanceExportName } from './domain/attendance-export'
import { fileDownloads, saveDownload } from './project-ui/file-downloads'
import { useDataTask } from './workers/useDataTask'
import { dataTask } from './workers/client'
import { upgradeReviewState } from './domain/review-state'
import { changeReviews } from './domain/review-state'
import type { Cell, TableFormat } from './domain/spreadsheet'
import {
  bindVersion,
  cleaningWorksheetVersions,
  attachImportedProject,
  moduleVersions,
  sourceForVersion,
  dataRows,
  emptyCleaningDraft,
  latestVersionUpdate,
  manualCorrectionConfig,
  resultVersion,
  toolNames,
  versionById,
} from './domain/project'
import type {
  AttendanceConfig,
  DataVersion,
  SummaryState,
  ProjectSnapshot,
  Tool,
} from './domain/project'
import { summarizeRows } from './domain/statistics'
import { defaultWorkspace } from './domain/attendance-workbench/types'
import { isBlockSheet } from './domain/attendance-workbench/source'
import { persistAttendance, updateAttendanceWorkspace } from './domain/attendance-project'
import { HomePage } from './InformationPages'
import { ToolIcon } from './ToolIcon'
import { tools } from './tool-directory'
import { ToolPage } from './project-ui/ToolPage'
import { ProjectBackup } from './project-ui/ProjectBackup'
import { FileTaskStatus } from './project-ui/FileTaskStatus'
import './project-ui/project.css'
export type { Tool } from './domain/project'

export function ImportCheck({
  mode,
  onContinue,
}: {
  mode?: Tool | 'home'
  onContinue: (tool: Tool) => void
}) {
  const store = useLocalProject()
  const { task, processing, cancel } = useDataTask()
  const downloads = fileDownloads(task)
  const { project, busy, saving } = store
  const [packageMode, setPackageMode] = useState<'backup' | 'restore'>()
  const importField = useRef<HTMLInputElement>(null)
  const [projectPanel, setProjectPanel] = useState(false)
  const [transferId, setTransferId] = useState('')
  const [manualEntryId, setManualEntryId] = useState<string>()
  const [cleaningSession, setCleaningSession] = useState(0)
  const [rollbackError, setRollbackError] = useState('')
  const onHome = mode === 'home'
  const tool = mode && mode !== 'home' ? mode : undefined
  const input =
    project && tool && project.modules[tool].inputId
      ? versionById(project, project.modules[tool].inputId)
      : undefined
  const inputSource = project && input ? sourceForVersion(project, input.id) : undefined
  const inputFileName = inputSource?.fileName ?? ''
  const reviewSource = project && input && tool === 'cleaning' ? cleaningReviewSource(project, input) : undefined
  const cleaningResult = project?.modules.cleaning.resultId
    ? versionById(project, project.modules.cleaning.resultId)
    : undefined
  const replayTarget = project?.modules.cleaning.replayVersionId
    ? versionById(project, project.modules.cleaning.replayVersionId)
    : undefined

  function outputVersions(): DataVersion[] {
    if (!project || !tool || !input) return []
    if (tool === 'cleaning' && replayTarget) return [replayTarget]
    const state = project.modules[tool]
    if (tool === 'attendance') {
      const attendance = project.modules.attendance
      return [
        input,
        ...[attendance.detailId, attendance.summaryId]
          .filter((id): id is string => !!id)
          .map((id) => versionById(project, id)),
      ]
    }
    return [
      input,
      ...('resultId' in state && state.resultId ? [versionById(project, state.resultId)] : []),
    ]
  }
  const outputs = outputVersions()
  const transfer = outputs.find((data) => data.id === transferId) ?? outputs.at(-1)
  const newer = project && input ? latestVersionUpdate(project, input) : undefined

  function move(target: Tool, id: string) {
    if (!project) return
    const existing = project.modules[target]
    const cancelReplay = target === 'cleaning' && !!replayTarget && existing.inputId === id
    if (existing.inputId === id && !cancelReplay && !(tool === 'attendance' && target === 'cleaning')) {
      onContinue(target)
      return
    }
    if (
      !window.confirm(
        '将所选数据版本用于' + toolNames[target] + '？原结果版本会保留，目标模块需重新配置或计算。'
      )
    )
      return
    if (target === 'cleaning') setManualEntryId(undefined)
    setRollbackError('')
    void store.run(async () => {
      await store.commit((current) => {
        const next = bindVersion(current, target, id)
        if (cancelReplay) return {
          ...next,
          modules: {
            ...next.modules,
            cleaning: { ...next.modules.cleaning, replayVersionId: undefined, pipeline: undefined },
          },
        }
        if (target !== 'cleaning' || tool !== 'attendance') return next
        return {
          ...next,
          modules: {
            ...next.modules,
            cleaning: {
              ...next.modules.cleaning,
              context: 'attendance',
              resultId: undefined,
              redoId: undefined,
              config: { ...next.modules.cleaning.config, deduplicate: false },
              draft: { ...emptyCleaningDraft },
            },
          },
        }
      })
      if (cancelReplay) setCleaningSession((value) => value + 1)
      setTransferId('')
      onContinue(target)
    })
  }

  function selectCleaningResult(forManualCorrection: boolean) {
    const id = cleaningResult?.id
    if (!id) return
    void store.run(async () => {
      setManualEntryId(forManualCorrection ? id : undefined)
      await store.commit((current) => {
        if (current.modules.cleaning.resultId !== id)
          throw new Error('清洗结果已变化，请重新操作。')
        const next = bindVersion(current, 'cleaning', id)
        if (forManualCorrection || !next.modules.cleaning.context) return next
        return {
          ...next,
          modules: {
            ...next.modules,
            cleaning: { ...next.modules.cleaning, context: undefined },
          },
        }
      })
      setTransferId('')
    })
  }

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || !tool) return
    void store.run(async () => {
      const existing = project ?? (store.recent ? await upgradeReviewState(await dataTask('prepare', { project: store.recent }), true) : undefined)
      if (
        existing?.modules[tool].inputId &&
        !window.confirm(
          '仅更换' +
            toolNames[tool] +
            '模块的文件，并重置本模块设置与当前结果；其他模块保持不变，历史数据保留。是否继续？'
        )
      )
        return
      const finish = tool === 'attendance' ? startOperation('import') : undefined
      try {
        const imported = await task('create', { file, tool })
        if (project)
          await store.commit((current) => attachImportedProject(current, imported, tool))
        else
          await store.open(
            existing
              ? attachImportedProject(existing, imported, tool)
              : imported,
            false
          )
        setTransferId('')
        finish?.('success')
      } catch (error) {
        finish?.(error instanceof Error && error.message === '操作已取消，原项目保持不变。' ? 'cancel' : 'failure')
        throw error
      }
    })
  }

  function restoreRecent() {
    void store.run(async () => {
      const restored = await store.restore()
      onContinue(restored.lastTool)
    })
  }

  async function restoreSnapshot(snapshot: ProjectSnapshot) {
    let failure: unknown
    let restoredSuccessfully = false
    await store.run(async () => {
      try {
        const restored = await store.open(snapshot, false)
        restoredSuccessfully = true
        setTransferId('')
        setProjectPanel(false)
        onContinue(restored.lastTool)
      } catch (error) {
        failure = error
        throw error
      }
    })
    if (failure) throw failure
    if (!restoredSuccessfully) throw new Error('正在处理其他操作，请稍后重试恢复。')
  }

  function downloadRows(rows: Cell[][], sheet: string, name: string, format: TableFormat = 'xlsx') {
    void store.run(() => downloads.rows(rows, sheet, name, format))
  }

  function summaryConfig(view: 'statistics' | 'chart', patch: Partial<SummaryState['config']>) {
    store.edit((current) => ({
      ...current,
      lastTool: view,
      modules: {
        ...current.modules,
        [view]: {
          ...current.modules[view],
          config: { ...current.modules[view].config, ...patch },
          resultId: undefined,
        },
      },
    }))
  }

  function calculateSummary(view: 'statistics' | 'chart') {
    void store.run(async () => {
      await store.commit((current) => {
        const state = current.modules[view]
        const data = versionById(current, state.inputId)
        const result = resultVersion(
          data,
          view,
          summarizeRows(dataRows(data), Number(state.config.group), Number(state.config.amount)),
          view,
          state.config,
          '用户确认分组与金额列后计算'
        )
        return {
          ...current,
          lastTool: view,
          versions: [...current.versions, result],
          modules: {
            ...current.modules,
            [view]: { ...state, resultId: result.id },
          },
        }
      })
    })
  }

  function attendanceConfig(patch: Partial<AttendanceConfig>) {
    store.edit((current) => ({
      ...current,
      lastTool: 'attendance',
      modules: {
        ...current.modules,
        attendance: {
          ...current.modules.attendance,
          config: { ...current.modules.attendance.config, ...patch },
          choices: {},
          calculated: false,
          detailId: undefined,
          summaryId: undefined,
        },
      },
    }))
  }

  const projectDialog = packageMode && (
    <ProjectBackup
      key={packageMode}
      mode={packageMode}
      project={project}
      onClose={() => setPackageMode(undefined)}
      onRestore={restoreSnapshot}
    />
  )

  if (onHome) {
    return (
      <>
        <HomePage
          fileName={project?.fileName ?? store.recent?.fileName}
          ready={store.ready}
          busy={busy || saving}
          canBackup={!!project}
          onContinue={() => project ? onContinue(project.lastTool) : restoreRecent()}
          onBackup={() => setPackageMode('backup')}
          onRestore={() => setPackageMode('restore')}
        />
        {busy && <FileTaskStatus className="site-page" message="正在处理…" onCancel={processing ? cancel : undefined} />}
        {store.error && <p className="site-page" role="alert">{store.error}</p>}
        {projectDialog}
      </>
    )
  }

  const definition = tools.find((item) => item.path === tool)
  if (!tool || !definition) return null

  const availableVersions = project && input ? moduleVersions(project, tool) : []
  const originalSheets = availableVersions.filter((version) => version.kind === 'source')
  const originalSheet = tool === 'cleaning'
    ? originalSheets.find((version) => version.sheetName === input?.sheetName)
    : undefined
  const sheetVersions = availableVersions.filter((version) => version.sheetName === input?.sheetName)
  const worksheetVersions = tool === 'cleaning' && input
    ? cleaningWorksheetVersions(sheetVersions, input.sheetName)
    : []
  const versionNumber = (version: DataVersion) =>
    (tool === 'cleaning' ? worksheetVersions : availableVersions).indexOf(version) + 1
  const versionLabel = (version: DataVersion) => {
    const number = versionNumber(version)
    return number ? 'V' + number + ' · ' + version.label : version.label
  }
  const cleaningHistory = tool === 'cleaning'
    ? cleaningVersionHistory(worksheetVersions.map((data, index) => ({ data, number: index + 1 })))
    : []
  const selectedCleaningVersion = cleaningResult ?? replayTarget ?? input
  const canRollback = !!project && !!selectedCleaningVersion && !replayTarget &&
    !project.modules.cleaning.context && versionNumber(selectedCleaningVersion) > 0 &&
    worksheetVersions.slice(versionNumber(selectedCleaningVersion)).some(({ kind }) => kind === 'cleaning')
  async function rollback() {
    if (!project || !selectedCleaningVersion || !canRollback) return
    setRollbackError('')
    try {
      const plan = planCleaningRollback(project, selectedCleaningVersion.id)
      if (!window.confirm(
        '回退到 ' + plan.targetLabel + ' 并重做？\n\n' +
        '本工作表将永久删除 ' + plan.removedLabels.join('、') +
        '。确认后可调整保留的步骤，预览并执行后生成新版本。'
      )) return
      await store.transact((current) => {
        if (current.id !== project.id || current.revision !== project.revision)
          throw new Error('项目已变化，请重新选择版本并确认回退。')
        return plan.next
      })
      setCleaningSession((value) => value + 1)
      setManualEntryId(undefined)
      setTransferId('')
    } catch (cause) {
      setRollbackError(cause instanceof Error ? cause.message : '回退失败，已保留现有版本。')
    }
  }
  const versionPicker = input && cleaningHistory.length > 0 && (
    <label className="project-history-picker">
      <span>数据版本</span>
      <select
        aria-label="当前工作表的数据版本"
        value={selectedCleaningVersion?.id}
        disabled={busy || saving || sheetVersions.length < 2}
        onChange={(event) => {
          const id = event.target.value
          if (id !== input.id || replayTarget) {
            move('cleaning', id)
            return
          }
          if (!cleaningResult || !window.confirm('切换到这个数据版本？已保存的结果可随时重新选择。')) return
          void store.run(async () => {
            await store.commit((current) => restoreCleaningResult(current, id, 'undo'))
          })
        }}
      >
        {sheetVersions.map((data) => {
          const entry = cleaningHistory[versionNumber(data) - 1]
          return <option key={data.id} value={data.id}>{entry ? 'V' + entry.number + ' · ' + entry.label : data.label}</option>
        })}
      </select>
    </label>
  )
  const attendanceProjectOpen = projectPanel && tool === 'attendance'
  const fromAttendance = tool === 'cleaning' && project?.modules.cleaning.context === 'attendance'
  const projectActions = (
    <div className="project-actions">
      <div className="project-actions-main">
        <span className="project-actions-label">
          <ToolIcon name="folder" />
          项目
        </span>
        {!input && <FileTaskStatus
          message={busy ? '正在处理…' : saving ? '正在自动保存…' : store.status}
          onCancel={processing ? cancel : undefined}
        />}
      </div>
      <div className="button-row">
        {store.recent && !project && (
          <button className="secondary" disabled={busy || !store.ready} onClick={restoreRecent}>
            继续最近项目 →
          </button>
        )}
        {project && (
          <button
            className="secondary"
            disabled={busy || saving}
            onClick={() => setPackageMode('backup')}
          >
            备份项目
          </button>
        )}
        <button
          className="secondary"
          disabled={busy || saving || !store.ready}
          onClick={() => setPackageMode('restore')}
        >
          恢复项目
        </button>
      </div>
    </div>
  )

  const controls = (
    <>
      <input
        hidden
        type="file"
        ref={importField}
        accept=".csv,.xlsx,.xls"
        aria-label="选择导入文件"
        onChange={selectFile}
        disabled={busy || !store.ready}
      />
      {attendanceProjectOpen && (
        <div className="review-project-backdrop" onClick={() => setProjectPanel(false)} />
      )}
      <section
        className={'project-controls card' + (attendanceProjectOpen ? ' review-project-open' : '')}
        role={attendanceProjectOpen ? 'dialog' : undefined}
        aria-label={attendanceProjectOpen ? '项目管理' : undefined}
      >
        {attendanceProjectOpen && (
          <button className="secondary review-project-close" onClick={() => setProjectPanel(false)}>
            关闭项目菜单 ×
          </button>
        )}
        {project && input ? (
          <div className="project-source-bar">
            <div className="project-file-card">
              <span className="project-source-icon"><ToolIcon name="file" /></span>
              <div>
                <strong title={inputFileName}>{inputFileName}</strong>
                <small>
                  {Math.max(0, dataRows(input).length - 1).toLocaleString()} 行 ·{' '}
                  {input.rows[0]?.length ?? 0} 列
                </small>
              </div>
            </div>
            <label className="project-source-version">
              {originalSheet ? '工作表' : '使用的数据'}
              <select
                value={originalSheet?.id ?? input.id}
                disabled={busy}
                onChange={(event) => move(tool, event.target.value)}
              >
                {(originalSheet ? originalSheets : availableVersions).map((data) => (
                  <option key={data.id} value={data.id}>
                    {originalSheet ? data.sheetName : versionLabel(data)}
                  </option>
                ))}
              </select>
            </label>
            {originalSheet && (replayTarget ?? input).kind !== 'source' && (
              <span className="project-result-version">
                正在使用结果{versionNumber(replayTarget ?? input) ? ' V' + versionNumber(replayTarget ?? input) : ''}
              </span>
            )}
            <div className="project-source-actions">
              <button
                className="secondary"
                disabled={busy || saving || !store.ready}
                onClick={() => importField.current?.click()}
              >
                更换文件
              </button>
              <details
                className="project-tools-panel"
                open={attendanceProjectOpen || (fromAttendance && !cleaningResult) || undefined}
              >
                <summary>数据与项目</summary>
                <div className="project-tools-content">
                  {tool !== 'cleaning' && originalSheet && sheetVersions.length > 1 && (
                    <label className="project-history-picker">
                      当前工作表的数据版本
                      <select
                        value={input.id}
                        disabled={busy}
                        onChange={(event) => move(tool, event.target.value)}
                      >
                        {sheetVersions.map((version) => (
                          <option key={version.id} value={version.id}>{versionLabel(version)}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {transfer && project && tool && (
                    <details className="transfer-panel">
                      <summary>用于其他工具</summary>
                      <label>
                        选择要共享的数据
                        <select
                          aria-label="用于其他工具的数据"
                          value={transfer.id}
                          disabled={busy}
                          onChange={(event) => setTransferId(event.target.value)}
                        >
                          {outputs.map((data) => (
                            <option key={data.id} value={data.id}>
                              {data.id === input?.id ? '当前输入 · ' : '结果 · '}
                              {data.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="button-row">
                        {(Object.keys(toolNames) as Tool[])
                          .filter((target) => target !== tool)
                          .map((target) => (
                            <button
                              key={target}
                              className="secondary"
                              type="button"
                              disabled={busy}
                              onClick={() => move(target, transfer.id)}
                            >
                              {target === 'attendance' ? '进入考勤（校验数据）' : '用于' + toolNames[target]}
                            </button>
                          ))}
                      </div>
                    </details>
                  )}
                  {projectActions}
                </div>
              </details>
            </div>
            {input.footerRows && (
              <p className="project-source-note">跨模块处理时自动排除末尾合计。</p>
            )}
            {newer && tool !== 'cleaning' && (
              <p className="project-source-note">
                有较新的处理结果，当前仍引用原版本。
                <button
                  className="secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => move(tool, newer.id)}
                >
                  使用新版数据
                </button>
              </p>
            )}
          </div>
        ) : (
          <>
            <h2>{tool === 'attendance' ? '考勤数据源' : '导入表格'}</h2>
            <div className="project-import-zone">
              <span className="project-import-icon"><ToolIcon name="file" /></span>
              <small>XLSX / XLS / CSV</small>
              <button disabled={busy || !store.ready} onClick={() => importField.current?.click()}>
                选择文件
              </button>
            </div>
            {projectActions}
          </>
        )}
        {project && input && <FileTaskStatus
          className="project-save-status"
          message={busy ? '正在处理…' : saving ? '正在自动保存…' : store.status}
          onCancel={processing ? cancel : undefined}
        />}
      </section>
      {store.error && <p className="project-layout-error" role="alert">{store.error}</p>}
      {processing && <FileTaskStatus className="project-task-review" message="正在处理…" onCancel={cancel} />}
      {projectDialog}
    </>
  )

  return (
    <ToolPage key={tool} tool={definition} loaded={!!input} controls={controls} ready={store.ready} existing={!!input || !!store.recent}>
      {project && input && tool && (
        <div className="tool-content">
          {tool === 'cleaning' && reviewSource && (
            <CleaningWorkbench
              key={JSON.stringify([project.id, input.id, cleaningSession])}
              reviews={new Map(project.cleaningReviews?.find(r => r.sourceVersionId === reviewSource.id)?.entries ?? [])}
              onReviews={(change) => store.transact(current => changeReviews(current, reviewSource.id, change))}
              reviewSource={reviewSource}
              input={input}
              fileName={inputFileName}
              sourceBytes={inputSource?.bytes}
              state={project.modules.cleaning}
              result={cleaningResult}
              replayTarget={replayTarget}
              versionHistory={cleaningHistory}
              versionPicker={versionPicker}
              onRollback={canRollback ? rollback : undefined}
              rollbackError={rollbackError}
              startInManualCorrection={input.id === manualEntryId}
              busy={busy || saving}
              onApply={(steps, baseline) =>
                store.transact((current) => {
                  if (current.modules.cleaning !== baseline)
                    throw new Error('清洗输入或已保存结果已变化，请重新预览。')
                  return executeCleaningPlan(
                    saveCleaningPlan(current, input.id, steps), input.id, steps, baseline.pipeline
                  )
                })
              }
              onHistory={(action) =>
                store.transact((current) => restoreCleaningResult(current, input.id, action))
              }
              onContinue={() => {
                if (cleaningResult) move('cleaning', cleaningResult.id)
              }}
              onEditResult={() => selectCleaningResult(true)}
              onExport={(rows, format, name) =>
                downloadRows(rows, input.sheetName, name ?? 'jx-cleaning.xlsx', format)
              }
            >
              <CleaningPanel
                input={input}
                state={project.modules.cleaning}
                result={cleaningResult}
                busy={busy}
                onDraft={(change) =>
                  store.edit((current) => {
                    const cleaning = current.modules.cleaning
                    if (cleaning.inputId !== input.id) throw new Error('清洗输入已变更。')
                    const draft = change(cleaning.draft ?? emptyCleaningDraft)
                    return {
                      ...current,
                      lastTool: 'cleaning',
                      modules: {
                        ...current.modules,
                        cleaning: {
                          ...cleaning,
                          config: draft.previewed ? manualCorrectionConfig : cleaning.config,
                          draft,
                          redoId: undefined,
                        },
                      },
                    }
                  })
                }
                onApply={(data, baseline) =>
                  store.transact((current) => {
                    if (current.modules.cleaning !== baseline)
                      throw new Error('输入或修正草稿已变化，请重新预览。')
                    return {
                      ...current,
                      lastTool: 'cleaning',
                      versions: [...current.versions, data],
                      modules: {
                        ...current.modules,
                        cleaning: {
                          ...current.modules.cleaning,
                          resultId: data.id,
                          pipeline: undefined,
                          redoId: undefined,
                          draft: undefined,
                        },
                      },
                    }
                  })
                }
                onUndo={() =>
                  store.edit((current) => ({
                    ...current,
                    modules: {
                      ...current.modules,
                      cleaning: {
                        ...current.modules.cleaning,
                        redoId: current.modules.cleaning.resultId,
                        resultId: undefined,
                      },
                    },
                  }))
                }
                onReturnToCleaning={() => selectCleaningResult(false)}
                onReturnToAttendance={() => {
                  if (cleaningResult) move('attendance', cleaningResult.id)
                }}
                onExport={(rows, format) =>
                  downloadRows(rows, input.sheetName, 'jx-cleaning.xlsx', format)
                }
              />
            </CleaningWorkbench>
          )}
          {(tool === 'statistics' || tool === 'chart') && (
            <Statistics
              view={tool}
              input={input}
              state={project.modules[tool]}
              result={
                project.modules[tool].resultId
                  ? versionById(project, project.modules[tool].resultId!)
                  : undefined
              }
              busy={busy}
              onConfig={(patch) => summaryConfig(tool, patch)}
              onCalculate={() => calculateSummary(tool)}
              onExport={(rows, format) =>
                downloadRows(rows, '分组汇总', 'jx-statistics.xlsx', format)
              }
              onChartDownload={(png) => saveDownload(png, 'jx-chart.png')}
            />
          )}
          {tool === 'attendance' && (
            <Attendance
              projectId={project.id}
              key={input.id}
              input={input}
              fileName={inputFileName}
              saving={saving}
              onReplace={() => {
                setProjectPanel(false)
                importField.current?.click()
              }}
              onProject={() => setProjectPanel(true)}
              state={project.modules.attendance}
              busy={busy}
              onConfig={attendanceConfig}
              onWorkspace={(workbench) =>
                store.edit((current) => ({
                  ...current,
                  lastTool: 'attendance',
                  modules: {
                    ...current.modules,
                    attendance: {
                      ...current.modules.attendance,
                      workbench,
                      calculated: false,
                      choices: {},
                      detailId: undefined,
                      summaryId: undefined,
                    },
                  },
                }))
              }
              onSaveWorkspace={(workbench, kind) =>
                store.transact((current) =>
                  updateAttendanceWorkspace(
                    current,
                    {
                      projectId: project.id,
                      revision: project.revision,
                      inputId: input.id,
                      month: project.modules.attendance.config.month,
                    },
                    workbench,
                    kind
                  )
                )
              }
              onCalculate={() =>
                store.transact((current) =>
                  persistAttendance(current, {
                    ...current.modules.attendance,
                    workbench:
                      current.modules.attendance.workbench ??
                      defaultWorkspace(isBlockSheet(input.rows)),
                    calculated: true,
                    choices: {},
                  })
                )
              }
              onExport={async (sheets, draft, name) => {
                await trackOperation('export', () => downloads.tables(sheets, attendanceExportName(name, project.modules.attendance.config.month, draft)))
                window.dispatchEvent(new Event('jx-exported'))
              }}
              onClean={() => move('cleaning', input.id)}
            />
          )}
          {tool !== 'cleaning' && (
            <details className="source-preview card">
              <summary>查看输入数据与来源 · {Math.max(0, input.rows.length - 1)} 行</summary>
              <p className="muted">
                版本 {input.label}。原始文件保存在项目中，结果版本保留来源引用。
              </p>
              <DataPreview rows={input.rows} />
            </details>
          )}
        </div>
      )}
    </ToolPage>
  )
}
