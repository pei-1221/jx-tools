import { startOperation, trackOperation } from './operations/client'
import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Attendance } from './Attendance'
import { Statistics } from './Statistics'
import { QueryWorkbench } from './cleaning/QueryWorkbench'
import { queryHistory } from './cleaning/table-query'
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

/** 协调文件导入、工具切换、版本恢复和导出任务。 */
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
  const [guidedInput, setGuidedInput] = useState<string>()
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

  /** 获取指定工具可用的输出版本。 */
  function outputVersions(): DataVersion[] {
    if (!project || !tool || !input) return []
    if (tool === 'cleaning' && replayTarget) return [replayTarget]
    const state = project.modules[tool]
    if (tool === 'attendance') {
      const attendance = project.modules.attendance
      return [
        input,
        ...[attendance.detailId, attendance.summaryId]
          .filter(/* 保留满足“不满足“不满足“标识”””的记录。 */ (id): id is string => !!id)
          .map(/* 按项目版本标识恢复对应的数据集供选择。 */ (id) => versionById(project, id)),
      ]
    }
    return [
      input,
      ...('resultId' in state && state.resultId ? [versionById(project, state.resultId)] : []),
    ]
  }
  const outputs = outputVersions()
  const transfer = outputs.find(/* 查找首个满足“数据的标识等于transferId”的记录。 */ (data) => data.id === transferId) ?? outputs.at(-1)
  const newer = project && input ? latestVersionUpdate(project, input) : undefined

  /** 将目标工具绑定到指定数据版本后切换页面。 */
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
    void store.run(/* 保存跨模块输入绑定和清洗上下文后，再导航到目标工具。 */ async () => {
      await store.commit(/* 提交状态，将工具绑定到选定输入版本。 */ (current) => {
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
      if (cancelReplay) setCleaningSession(/* 切换清洗编辑会话，使旧预览失效。 */ (value) => value + 1)
      setTransferId('')
      onContinue(target)
    })
  }

  /** 切换当前查看的清洗结果。 */
  function selectCleaningResult(forManualCorrection: boolean) {
    const id = cleaningResult?.id
    if (!id) return
    void store.run(/* 核实选中的清洗结果仍为当前版本，再切换到查看或手工纠错。 */ async () => {
      setManualEntryId(forManualCorrection ? id : undefined)
      await store.commit(/* 提交状态，将工具绑定到选定输入版本。 */ (current) => {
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

  /** 读取选中文件并进入导入核对流程。 */
  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || !tool) return
    void store.run(/* 在任务内执行，兼容旧项目中已保存的核对状态，创建数据处理 Worker 并提交指定任务。 */ async () => {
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
          await store.commit(/* 提交状态，把导入结果接入已有项目。 */ (current) => attachImportedProject(current, imported, tool))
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

  /** 载入本机最近保存的项目。 */
  function restoreRecent() {
    void store.run(/* 最近项目读取成功后回到其最后使用的工具。 */ async () => {
      const restored = await store.restore()
      onContinue(restored.lastTool)
    })
  }

  /** 在校验后恢复所选项目快照。 */
  async function restoreSnapshot(snapshot: ProjectSnapshot) {
    let failure: unknown
    let restoredSuccessfully = false
    await store.run(/* 打开备份后清除旧的传递状态，恢复失败则向调用方报告。 */ async () => {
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

  /** 将指定数据行导出为电子表格。 */
  function downloadRows(rows: Cell[][], sheet: string, name: string, format: TableFormat = 'xlsx', dates?:import('./domain/spreadsheet').ExportDates) {
    void store.run(/* 通过统一任务状态执行当前页所选格式的文件导出。 */ () => downloads.rows(rows, sheet, name, format, dates))
  }

  /** 读取或更新统计汇总使用的字段配置。 */
  function summaryConfig(view: 'statistics' | 'chart', patch: Partial<SummaryState['config']>) {
    store.edit(/* 分组列或金额列变化后清除旧汇总，防止展示过期金额。 */ (current) => ({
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

  /** 使用当前配置计算汇总结果。 */
  function calculateSummary(view: 'statistics' | 'chart') {
    void store.run(/* 基于当前输入生成统计结果版本，再一起保存其配置和绑定。 */ async () => {
      await store.commit(/* 提交状态，按 ID 查找项目的数据版本，生成新的处理结果版本。 */ (current) => {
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

  /** 考勤配置修改后使旧选卡、明细与汇总失效，等待重算。 */
  function attendanceConfig(patch: Partial<AttendanceConfig>) {
    store.edit(/* 在保留其他模块状态的同时重置考勤计算结果。 */ (current) => ({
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
      onClose={/* 窗口关闭后，更新packageMode。 */ () => setPackageMode(undefined)}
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
          onContinue={/* 继续下一步时，按project选择对应结果。 */ () => project ? onContinue(project.lastTool) : restoreRecent()}
          onBackup={/* 响应 onBackup，更新packageMode为“backup”。 */ () => setPackageMode('backup')}
          onRestore={/* 响应 onRestore，更新packageMode为“restore”。 */ () => setPackageMode('restore')}
        />
        {busy && <FileTaskStatus className="site-page" message="正在处理…" onCancel={processing ? cancel : undefined} />}
        {store.error && <p className="site-page" role="alert">{store.error}</p>}
        {projectDialog}
      </>
    )
  }

  const definition = tools.find(/* 查找首个满足“path等于tool”的记录。 */ (item) => item.path === tool)
  if (!tool || !definition) return null

  const availableVersions = project && input ? moduleVersions(project, tool) : []
  const originalSheets = availableVersions.filter(/* 保留满足“kind等于“来源””的记录。 */ (version) => version.kind === 'source')
  const originalSheet = tool === 'cleaning'
    ? originalSheets.find(/* 查找首个满足“版本的工作表名称等于输入的工作表名称”的记录。 */ (version) => version.sheetName === input?.sheetName)
    : undefined
  const sheetVersions = availableVersions.filter(/* 保留满足“版本的工作表名称等于输入的工作表名称”的记录。 */ (version) => version.sheetName === input?.sheetName)
  const worksheetVersions = tool === 'cleaning' && input
    ? cleaningWorksheetVersions(sheetVersions, input.sheetName)
    : []
  /** 提取版本序号供界面展示。 */
  const versionNumber = (version: DataVersion) =>
    (tool === 'cleaning' ? worksheetVersions : availableVersions).indexOf(version) + 1
  /** 为输入或输出版本生成可读名称。 */
  const versionLabel = (version: DataVersion) => {
    const number = versionNumber(version)
    return number ? 'V' + number + ' · ' + version.label : version.label
  }
  const cleaningHistory = tool === 'cleaning'
    ? cleaningVersionHistory(worksheetVersions.map(/* 转换 worksheetVersions 中的每一项，组装包含数据、number的记录。 */ (data, index) => ({ data, number: index + 1 })))
    : []
  const selectedCleaningVersion = cleaningResult ?? replayTarget ?? input
  const canRollback = !!project && !!selectedCleaningVersion && !replayTarget &&
    !project.modules.cleaning.context && versionNumber(selectedCleaningVersion) > 0 &&
    worksheetVersions.slice(versionNumber(selectedCleaningVersion)).some(/* 检查是否存在满足“kind等于“cleaning””的记录。 */ ({ kind }) => kind === 'cleaning')
  /** 把选定的历史版本恢复到工作区。 */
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
      await store.transact(/* 核对项目和修订号仍一致后，提交已确认的回退方案。 */ (current) => {
        if (current.id !== project.id || current.revision !== project.revision)
          throw new Error('项目已变化，请重新选择版本并确认回退。')
        return plan.next
      })
      setCleaningSession(/* 切换清洗编辑会话，使旧预览失效。 */ (value) => value + 1)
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
        onChange={/* 切换已保存的数据版本；返回已有结果的输入时先确认。 */ (event) => {
          const id = event.target.value
          if (id !== input.id || replayTarget) {
            move('cleaning', id)
            return
          }
          if (!cleaningResult || !window.confirm('切换到这个数据版本？已保存的结果可随时重新选择。')) return
          void store.run(/* 把用户选定的历史清洗结果恢复为当前工作版本。 */ async () => {
            await store.commit(/* 提交状态，把选定结果恢复为项目当前使用的清洗版本。 */ (current) => restoreCleaningResult(current, id, 'undo'))
          })
        }}
      >
        {sheetVersions.map(/* 转换 sheetVersions 中的每一项，提取版本序号供界面展示。 */ (data) => {
          const entry = cleaningHistory[versionNumber(data) - 1]
          return <option key={data.id} value={data.id}>{entry ? 'V' + entry.number + ' · ' + entry.label : data.label}</option>
        })}
      </select>
    </label>
  )
  const attendanceProjectOpen = projectPanel && tool === 'attendance'
  const fromAttendance = tool === 'cleaning' && project?.modules.cleaning.context === 'attendance'
  const cleaningState = project?.modules.cleaning
  const useTable = tool === 'cleaning' && !!input && !fromAttendance && !replayTarget &&
    !cleaningState?.pipeline && !cleaningState?.redoId && !cleaningState?.draft?.edits.length &&
    !cleaningState?.draft?.previewed && manualEntryId !== input.id &&
    (!cleaningResult || !!queryHistory(cleaningResult))
  const showTable = useTable && guidedInput !== input?.id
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
            onClick={/* 点击时，更新packageMode为“backup”。 */ () => setPackageMode('backup')}
          >
            备份项目
          </button>
        )}
        <button
          className="secondary"
          disabled={busy || saving || !store.ready}
          onClick={/* 点击时，更新packageMode为“restore”。 */ () => setPackageMode('restore')}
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
        <div className="review-project-backdrop" onClick={/* 点击时，更新projectPanel为假。 */ () => setProjectPanel(false)} />
      )}
      <section
        className={'project-controls card' + (attendanceProjectOpen ? ' review-project-open' : '')}
        role={attendanceProjectOpen ? 'dialog' : undefined}
        aria-label={attendanceProjectOpen ? '项目管理' : undefined}
      >
        {attendanceProjectOpen && (
          <button className="secondary review-project-close" onClick={/* 点击时，更新projectPanel为假。 */ () => setProjectPanel(false)}>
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
                onChange={/* 输入或选择改变时，将目标工具绑定到指定数据版本后切换页面。 */ (event) => move(tool, event.target.value)}
              >
                {(originalSheet ? originalSheets : availableVersions).map(/* 区分原始工作表与普通版本，展示当前工具可选的输入。 */ (data) => (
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
                onClick={/* 点击时，触发控件操作。 */ () => importField.current?.click()}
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
                        onChange={/* 输入或选择改变时，将目标工具绑定到指定数据版本后切换页面。 */ (event) => move(tool, event.target.value)}
                      >
                        {sheetVersions.map(/* 转换 sheetVersions 中的每一项，生成下拉选项。 */ (version) => (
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
                          onChange={/* 输入或选择改变时，更新transferId。 */ (event) => setTransferId(event.target.value)}
                        >
                          {outputs.map(/* 转换 outputs 中的每一项，生成下拉选项。 */ (data) => (
                            <option key={data.id} value={data.id}>
                              {data.id === input?.id ? '当前输入 · ' : '结果 · '}
                              {data.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="button-row">
                        {(Object.keys(toolNames) as Tool[])
                          .filter(/* 保留满足“目标不等于tool”的记录。 */ (target) => target !== tool)
                          .map(/* 列出允许接收该数据版本的目标模块。 */ (target) => (
                            <button
                              key={target}
                              className="secondary"
                              type="button"
                              disabled={busy}
                              onClick={/* 点击时，将目标工具绑定到指定数据版本后切换页面。 */ () => move(target, transfer.id)}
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
                  onClick={/* 点击时，将目标工具绑定到指定数据版本后切换页面。 */ () => move(tool, newer.id)}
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
              <button disabled={busy || !store.ready} onClick={/* 点击时，触发控件操作。 */ () => importField.current?.click()}>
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
          {showTable && <QueryWorkbench key={input.id} input={input} result={cleaningResult}
            fileName={inputFileName} sourceBytes={inputSource?.bytes} sheets={originalSheets} busy={busy || saving}
            onGuide={() => {
              if (cleaningResult) {
                setGuidedInput(cleaningResult.id)
                selectCleaningResult(false)
              } else setGuidedInput(input.id)
            }}
            onSave={(tableSteps, output) => store.transact(current => {
              if (current.revision !== project.revision || current.modules.cleaning.inputId !== input.id)
                throw new Error('当前项目已变化，请重新预览。')
              const version = resultVersion(input, 'cleaning', output.rows, 'cleaning', {tableSteps}, '表格工作台')
              version.sourceRows = output.sourceRows
              return {...current, lastTool:'cleaning', versions:[...current.versions,version], modules:{
                ...current.modules, cleaning:{...current.modules.cleaning, resultId:version.id, redoId:undefined, draft:undefined}
              }}
            })}
            onExport={(rows,format,dates) => downloadRows(rows,input.sheetName,'jx-cleaning.xlsx',format,dates)} />}
          {useTable && !showTable && <button className="secondary" onClick={() => setGuidedInput(undefined)}>返回表格工作台</button>}
          {tool === 'cleaning' && !showTable && reviewSource && (
            <CleaningWorkbench
              key={JSON.stringify([project.id, input.id, cleaningSession])}
              reviews={new Map(project.cleaningReviews?.find(/* 查找首个满足“sourceVersionId等于标识”的记录。 */ r => r.sourceVersionId === reviewSource.id)?.entries ?? [])}
              onReviews={/* 响应 onReviews，将相关变更放到同一笔项目更新中。 */ (change) => store.transact(/* 一并提交项目变更，将人工核对变更合入当前状态。 */ current => changeReviews(current, reviewSource.id, change))}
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
              onApply={/* 响应 onApply，将相关变更放到同一笔项目更新中。 */ (steps, baseline) =>
                store.transact(/* 一并提交项目变更，按计划产生并登记清洗结果版本，将清洗计划保存到项目。 */ (current) => {
                  if (current.modules.cleaning !== baseline)
                    throw new Error('清洗输入或已保存结果已变化，请重新预览。')
                  return executeCleaningPlan(
                    saveCleaningPlan(current, input.id, steps), input.id, steps, baseline.pipeline
                  )
                })
              }
              onHistory={/* 响应 onHistory，将相关变更放到同一笔项目更新中。 */ (action) =>
                store.transact(/* 一并提交项目变更，把选定结果恢复为项目当前使用的清洗版本。 */ (current) => restoreCleaningResult(current, input.id, action))
              }
              onContinue={/* 继续下一步时，将目标工具绑定到指定数据版本后切换页面。 */ () => {
                if (cleaningResult) move('cleaning', cleaningResult.id)
              }}
              onEditResult={/* 响应 onEditResult，切换当前查看的清洗结果。 */ () => selectCleaningResult(true)}
              onExport={/* 确认导出时，将指定数据行导出为电子表格。 */ (rows, format, name) =>
                downloadRows(rows, input.sheetName, name ?? 'jx-cleaning.xlsx', format)
              }
            >
              <CleaningPanel
                input={input}
                state={project.modules.cleaning}
                result={cleaningResult}
                busy={busy}
                onDraft={/* 把草稿编辑交给项目存储，以便之后回到当前清洗进度。 */ (change) =>
                  store.edit(/* 验证编辑目标仍是当前输入，再保存清洗草稿。 */ (current) => {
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
                onApply={/* 响应 onApply，将相关变更放到同一笔项目更新中。 */ (data, baseline) =>
                  store.transact(/* 一并提交项目变更，组装包含lastTool、各版本、模块的记录。 */ (current) => {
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
                onUndo={/* 用户撤销当前清洗结果时更新项目中的结果引用。 */ () =>
                  store.edit(/* 只调整清洗模块的撤销和重做状态。 */ (current) => ({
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
                onReturnToCleaning={/* 响应 onReturnToCleaning，切换当前查看的清洗结果。 */ () => selectCleaningResult(false)}
                onReturnToAttendance={/* 响应 onReturnToAttendance，将目标工具绑定到指定数据版本后切换页面。 */ () => {
                  if (cleaningResult) move('attendance', cleaningResult.id)
                }}
                onExport={/* 确认导出时，将指定数据行导出为电子表格。 */ (rows, format) =>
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
              onConfig={/* 响应 onConfig，读取或更新统计汇总使用的字段配置。 */ (patch) => summaryConfig(tool, patch)}
              onCalculate={/* 响应 onCalculate，使用当前配置计算汇总结果。 */ () => calculateSummary(tool)}
              onExport={/* 确认导出时，将指定数据行导出为电子表格。 */ (rows, format) =>
                downloadRows(rows, '分组汇总', 'jx-statistics.xlsx', format)
              }
              onChartDownload={/* 响应 onChartDownload，通过临时对象地址下载文件并在触发后释放地址。 */ (png) => saveDownload(png, 'jx-chart.png')}
            />
          )}
          {tool === 'attendance' && (
            <Attendance
              projectId={project.id}
              key={input.id}
              input={input}
              fileName={inputFileName}
              saving={saving}
              onReplace={/* 响应 onReplace，更新projectPanel为假，触发控件操作。 */ () => {
                setProjectPanel(false)
                importField.current?.click()
              }}
              onProject={/* 响应 onProject，更新projectPanel为真。 */ () => setProjectPanel(true)}
              state={project.modules.attendance}
              busy={busy}
              onConfig={attendanceConfig}
              onWorkspace={/* 接收修改后的考勤工作区并保存到当前项目。 */ (workbench) =>
                store.edit(/* 只更新考勤工作区，保留其他工具数据与配置。 */ (current) => ({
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
              onSaveWorkspace={/* 响应 onSaveWorkspace，将相关变更放到同一笔项目更新中。 */ (workbench, kind) =>
                store.transact(/* 用当前项目版本提交考勤写入，防止异步结果覆盖新的编辑。 */ (current) =>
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
              onCalculate={/* 响应 onCalculate，将相关变更放到同一笔项目更新中。 */ () =>
                store.transact(/* 一并提交项目变更，把考勤数据和设置写回项目。 */ (current) =>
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
              onExport={/* 汇集用户勾选的报表，并按确认的名称导出。 */ async (sheets, draft, name) => {
                await trackOperation('export', /* 让 Worker 生成含多个工作表的 XLSX 文件。 */ () => downloads.tables(sheets, attendanceExportName(name, project.modules.attendance.config.month, draft)))
                window.dispatchEvent(new Event('jx-exported'))
              }}
              onClean={/* 响应 onClean，将目标工具绑定到指定数据版本后切换页面。 */ () => move('cleaning', input.id)}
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
