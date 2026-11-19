import { useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { DataPreview } from '../DataPreview'
import { TableExport } from '../TableExport'
import { dataRows } from '../domain/project'
import type { CleaningState, DataVersion } from '../domain/project'
import { useDateDisplay } from './useDateDisplay'
import type { Cell, TableFormat } from '../domain/spreadsheet'
import { groups, newStep, operationLabel, operations, stepLabel } from './catalog'
import { runCleaning } from './engine'
import { compareCleaningPreview, indexPreviewRows, separateReviewedIssues } from './comparison'
import type { CleaningComparisonData } from './comparison'
import type { CleaningCorrection, CleaningIssue, CleaningOperation, CleaningStep } from './types'
import { StepEditor } from './StepEditor'
import { CleaningComparison } from './CleaningComparison'
import { CleaningGuide } from './CleaningGuide'
import { CleaningReviewStage } from './CleaningReviewStage'
import { cleaningAudit } from './audit'
import type { AuditIssue } from './audit'
import { inspectCleaning, inspectionSteps } from './inspection'
import { correctCleaningIssue } from './corrections'
import { reviewKey, reviewRowIdentity } from './reviews'
import type { CleaningReviews } from './reviews'
import { replayStepVersions } from './version-history'
import type { CleaningVersionHistory } from './version-history'
import './cleaning.css'

/** 按源记录标识找到已有的核对决定。 */
function reviewLookup(
  reviews: CleaningReviews,
  steps: CleaningStep[],
  rowIdentity: (inputRow: number) => string | number
) {
  return /* 以源行、规则和现值查询用户先前作出的核对决定。 */ (issue: CleaningIssue, displayed: Cell) => {
    const step = steps[issue.step - 1]
    if (!step || !reviews.size) return undefined
    const key = reviewKey(rowIdentity(issue.inputRow), issue, step, displayed)
    const batch = reviews.get(key)
    return batch === undefined ? undefined : { key, batch }
  }
}

/** 为操作补充适用的列配置。 */
function withColumns(step: CleaningStep, columns: number[]) {
  return {
    ...step,
    columns,
    ...(step.corrections && {
      corrections: step.corrections.filter(/* 保留满足“列包含列”的记录。 */ (item) => columns.includes(item.column)),
    }),
  }
}
/** 组织清洗计划、预览、问题处理和历史版本。 */
export function CleaningWorkbench({
  input,
  reviews,
  onReviews,
  reviewSource,
  fileName,
  sourceBytes,
  state,
  result,
  replayTarget,
  versionHistory,
  versionPicker,
  onRollback,
  rollbackError,
  startInManualCorrection,
  busy,
  children: legacy,
  onApply,
  onHistory,
  onContinue,
  onEditResult,
  onExport,
}: {
  input: DataVersion
  reviews: CleaningReviews
  onReviews: (change: (reviews: Map<string, string | null>) => void) => Promise<void>
  reviewSource: DataVersion
  fileName: string
  sourceBytes?: Uint8Array
  state: CleaningState
  result?: DataVersion
  replayTarget?: DataVersion
  versionHistory: CleaningVersionHistory
  versionPicker?: ReactNode
  onRollback?: () => void
  rollbackError?: string
  startInManualCorrection: boolean
  busy: boolean
  children: ReactNode
  onApply: (steps: CleaningStep[], baseline: CleaningState) => Promise<void>
  onHistory: (action: 'undo' | 'redo') => Promise<void>
  onContinue: () => void
  onEditResult: () => void
  onExport: (rows: Cell[][], format: TableFormat, name?: string) => void
}) {
  const [old, setOld] = useState(
    Boolean(
      startInManualCorrection || state.context === 'attendance' ||
      (!state.pipeline &&
        (result || state.redoId || state.draft?.previewed || state.draft?.edits.length))
    )
  )
  const confirmedSteps = result || state.redoId || replayTarget ? (state.pipeline ?? []) : []
  const currentVersionId = result?.id ?? replayTarget?.id ?? input.id
  const currentHistory = versionHistory.find(/* 查找首个满足“数据的标识等于currentVersionId”的记录。 */ ({ data }) => data.id === currentVersionId)
  const historyRows = versionHistory
    .filter(/* 取截至当前批次的历史清洗操作。 */ ({ data, number }) => data.kind === 'cleaning' && currentHistory && number <= currentHistory.number)
    .flatMap<{ key: string; number: number; step?: CleaningStep; label: string }>(/* 展开历史版本的各个规则；只含版本摘要时保留其标签。 */ ({ data, number, label, savedSteps }) => savedSteps.length
      ? savedSteps.map(/* 转换 savedSteps 中的每一项，组装包含键、number、步骤的记录。 */ (step) => ({
        key: data.id + ':' + step.id,
        number,
        step,
        label: stepLabel(step) + ' · ' + step.columns.length + ' 列',
      }))
      : [{ key: data.id, number, step: undefined, label }])
  const [reviewOpen, setReviewOpen] = useState<'pending' | 'reviewed'>()
  const [mode, setMode] = useState<'guide' | 'tools'>(replayTarget ? 'tools' : 'guide')
  const [inspectionRevision, setInspectionRevision] = useState(0)
  const [required, setRequired] = useState<number[]>(
    /** 从最近一次已保存的必填规则恢复所选字段。 */
    () =>
      state.pipeline
        ?.slice()
        .reverse()
        .find(/* 查找首个满足“步骤的操作标识等于“required””的记录。 */ (step) => step.operation === 'required')?.columns ?? []
  )
  const [chosen, setChosen] = useState<CleaningOperation[]>([])
  const [group, setGroup] = useState(0),
    [steps, setSteps] = useState<CleaningStep[]>(confirmedSteps),
    [active, setActive] = useState('')
  const [selected, setSelected] = useState<number[]>([]),
    [showOriginal, setShowOriginal] = useState(false),
    [preview, setPreview] = useState<{
      comparison: CleaningComparisonData
      baseline: CleaningState
    }>(),
    [working, setWorking] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('')
  const lock = useRef(false)
  const previewButton = useRef<HTMLButtonElement>(null)
  const headers = (input.rows[0] ?? []).map(
    /** 为无标题的字段生成能映射回列位置的标签。 */
    (cell, i) => String(cell ?? '') || '第' + (i + 1) + '列'
  )
  const current = steps.find(/* 定位侧栏中当前编辑的清洗步骤。 */ (step) => step.id === active)
  const stepsChanged = JSON.stringify(steps) !== JSON.stringify(confirmedSteps)
  const dirty = chosen.length > 0 || stepsChanged
  const rowIdentity = useMemo(/* 按依赖缓存计算结果，标识一个可跨预览匹配的原始行。 */ () => reviewRowIdentity(input, reviewSource), [input, reviewSource])
  const reviewsLoading = false
  const guideInput = result ?? replayTarget ?? input
  const displayedVersion = showOriginal ? input : guideInput
  const dateDisplay = useDateDisplay(sourceBytes, fileName, input.sheetName)
  const locked = busy || working || reviewsLoading
  const savedPreview = useMemo(/* 按依赖缓存计算结果，按配置顺序执行清洗并保留结果与来源关系。 */ () => {
    if (!result || !state.pipeline?.length) return undefined
    try {
      return runCleaning(input, state.pipeline)
    } catch {
      return undefined
    }
  }, [input, state.pipeline, result])
  const inspection = useMemo(
    /** 依据当前工作表、必填字段和扫描修订号重新计算检查建议。 */
    () => inspectCleaning(guideInput, required, input.rows[0]?.length ?? 0, String(inspectionRevision)),
    [guideInput, input, inspectionRevision, required]
  )
  const audit = useMemo(
    /** 按依赖缓存计算结果，按old或replayTarget选择对应结果。 */
    () => old || replayTarget ? [] : cleaningAudit(input, guideInput, inspection, savedPreview, state.pipeline ?? [], rowIdentity),
    [old, replayTarget, input, guideInput, inspection, savedPreview, state.pipeline, rowIdentity]
  )
  const pending = audit.filter(/* 保留满足“不满足“reviews包含键””的记录。 */ (item) => !reviews.has(item.key))
  const reviewed = audit.filter(/* 保留满足“reviews包含键”的记录。 */ (item) => reviews.has(item.key))
  const showReview = !replayTarget && (reviewsLoading || !!reviewOpen || pending.length > 0)

  const reviewedPreview = useMemo(
    /** 按依赖缓存计算结果，计算 预览且将已核对问题与待处理问题分开。 */
    () => preview && separateReviewedIssues(preview.comparison, reviewLookup(reviews, steps, rowIdentity)),
    [preview, reviews, rowIdentity, steps]
  )
  const evidenceIssues = reviewedPreview?.issues ?? []

  /** 在操作完成前避免重复提交。 */
  async function runLocked(operation: () => Promise<void>) {
    if (locked || lock.current) throw new Error('正在处理，请稍后重试。')
    lock.current = true
    setWorking(true)
    try {
      await operation()
    } finally {
      lock.current = false
      setWorking(false)
    }
  }

  /** 持久化本轮修改的核对决定。 */
  function updateReviews(change: (next: Map<string, string | null>) => void) {
    return runLocked(/* 在防止重复提交的任务中执行，通知调用方执行 onReviews。 */ async () => {
      await onReviews(change)
    })
  }

  /** 为选中的问题键保留核对结果。 */
  function keepReviewKeys(keys: string[], batch: string | null) {
    return updateReviews(/* 批量保存核对结论前检查是否已有同一决定，避免覆盖并发操作。 */ (next) => {
      if (keys.some(/* 检测其他操作是否已经核对了同一项。 */ (key) => next.has(key)))
        throw new Error('核对状态已变化，请重新选择。')
      for (const key of keys) next.set(key, batch)
    })
  }

  /** 保存审查项的保留决定。 */
  function keepAudit(items: AuditIssue[], batch: string | null) {
    const current = new Set(pending.map(/* 转换 待处理 中的每一项，取出键。 */ (item) => item.key))
    if (!items.length || items.some(/* 检查是否存在满足“不满足“当前值包含键””的记录。 */ (item) => !current.has(item.key)))
      throw new Error('待核对记录已变化，请重新选择。')
    setReviewOpen('pending')
    return keepReviewKeys(items.map(/* 转换 条目 中的每一项，取出键。 */ (item) => item.key), batch)
  }

  /** 按审查项启动修正流程。 */
  function correctAudit(item: AuditIssue, value: string) {
    return runLocked(/* 串行生成针对选中单元格的修正，并核对是否波及其他行列。 */ async () => {
      const record = pending.find(/* 查找首个满足“键等于键”的记录。 */ (candidate) => candidate.key === item.key)
      if (!record) throw new Error('待核对记录已变化，请重新选择。')
      const baseline = result ? confirmedSteps : []
      const plan = record.extraStep ? [...baseline, record.extraStep] : baseline
      const issue = record.extraStep ? { ...record.issue, step: plan.length } : record.issue
      const repaired = correctCleaningIssue(input, plan, issue, value)
      const before = dataRows(guideInput)
      const after = repaired.preview.rows
      const selectedRow = indexPreviewRows(dataRows(input).length - 1, repaired.preview)
        .get(issue.inputRow)
      if (!selectedRow || selectedRow[issue.column] === issue.original)
        throw new Error('修正后该值没有变化，请检查填写内容。')
      if (
        after.length !== before.length ||
        after[0].length !== before[0].length ||
        repaired.preview.sourceRows.some(/* 检查是否存在满足“行不等于guideInput.sourceRows[i]”的记录。 */ (row, i) => row !== guideInput.sourceRows[i]) ||
        after.some(/* 确认单格纠正没有意外改动其他行或列。 */ (row, i) => row.some(/* 检查待修正单元格以外是否还存在差异。 */ (cell, col) => cell !== (before[i][col] ?? null) &&
          !(row === selectedRow && col === issue.column)))
      ) throw new Error('修正会影响其他数据，请先调整相关清洗步骤。')
      setReviewOpen('pending')
      await onApply(repaired.steps, state)
      setSteps(repaired.steps)
      setActive('')
      setSelected([])
      setChosen([])
      setError('')
    })
  }

  /** 确认指定问题的处理结果。 */
  function confirmReview(issues: CleaningIssue[], batch: string | null) {
    if (!reviewedPreview || locked) throw new Error('预览已关闭，请重新打开。')
    const rows = new Map(reviewedPreview.issueRows.map(/* 按输入行号定位预览中出现异常的行。 */ (row) => [row.inputIndex, row]))
    const keys = issues.map(/* 为仍然有效的异常生成核对键，把原值或步骤变化判为过期。 */ (issue) => {
      const row = rows.get(issue.inputRow)
      const step = steps[issue.step - 1]
      if (!step || !row?.result || !row.issues?.get(issue.column)?.includes(issue))
        throw new Error('待核对记录已变化，请重新选择。')
      return reviewKey(rowIdentity(issue.inputRow), issue, step, row.result[issue.column] ?? null)
    })
    return keepReviewKeys(keys, batch)
  }
  /** 恢复已有核对项的状态。 */
  function restoreReview(key: string, batch?: string) {
    if (locked) throw new Error('正在处理，请稍后重试。')
    return updateReviews(/* 删除记录。 */ (next) => {
      if (!batch) next.delete(key)
      else for (const [entry, group] of next) if (group === batch) next.delete(entry)
    })
  }
  /** 为规则编辑创建临时配置。 */
  function draft(next: CleaningStep[]) {
    setSteps(next)
    setPreview(undefined)
    setError('')
    setMessage('')
  }
  /** 添加一项清洗操作。 */
  function add(operation: CleaningOperation) {
    const suggested = headers.findIndex(/* 按列标题寻找适合当前处理规则的初始字段。 */ (label) =>
      operation === 'date'
        ? /日期|年月/.test(label)
        : operation === 'time'
          ? /时间/.test(label)
          : operation === 'phone'
            ? /手机|电话/.test(label)
            : operation === 'certificate'
              ? /身份证|证件/.test(label)
              : operation === 'email'
                ? /邮箱|邮件|email/i.test(label)
                : /金额|价格|单价|数量/.test(label)
    )
    const columns = selected.length
      ? selected
      : operation === 'deduplicate' || operation === 'markDuplicates'
        ? headers.map(/* 转换 headers 中的每一项，返回i。 */ (_, i) => i)
        : [
            Math.max(
              0,
              [
                'number',
                'amount',
                'percent',
                'round',
                'date',
                'time',
                'phone',
                'certificate',
                'email',
              ].includes(operation)
                ? suggested
                : 0
            ),
          ]
    const step = newStep(
      operation,
      operation === 'removeEmptyRows' ? headers.map(/* 转换 headers 中的每一项，返回i。 */ (_, i) => i) : columns
    )
    draft([...(replayTarget ? steps : confirmedSteps), step])
    setActive(step.id)
    setSelected(step.columns)
  }
  /** 放弃尚未应用的编辑。 */
  function cancelDraft() {
    draft(confirmedSteps)
    setActive('')
    setSelected([])
    setChosen([])
  }
  /** 更新当前清洗计划。 */
  function changePlan(next: CleaningStep[]) {
    setMode('tools')
    setChosen([])
    draft(next)
    setActive('')
    setSelected([])
  }
  /** 执行当前选定的工作台操作。 */
  async function act(operation: () => Promise<void>) {
    if (locked || lock.current) return
    setError('')
    setMessage('')
    try {
      await runLocked(operation)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败，内容已保留。')
    }
  }
  /** 将选定的历史清洗结果恢复到工作区。 */
  async function restoreHistory(action: 'undo' | 'redo') {
    await onHistory(action)
    setActive('')
    setSelected([])
    setShowOriginal(false)
    setChosen([])
  }
  /** 切换操作涉及的列。 */
  function toggleColumn(column: number) {
    const next = selected.includes(column)
      ? selected.filter(/* 保留满足“c不等于列”的记录。 */ (c) => c !== column)
      : [...selected, column].sort(/* 比较两项以确定顺序，计算 a 与 b 的差。 */ (a, b) => a - b)
    setSelected(next)
    if (current)
      draft(steps.map(/* 转换 steps 中的每一项，按步骤的标识等于当前值的标识选择对应结果。 */ (step) => (step.id === current.id ? withColumns(step, next) : step)))
  }
  const issueRows: Cell[][] = [
    ['来源行', '字段', '步骤', '原始内容', '问题'],
    ...evidenceIssues.map(/* 导出核对证据时保留问题的来源和触发位置。 */ (issue) => [
      issue.row || '结果行' + (issue.inputRow + 1),
      headers[issue.column],
      issue.step,
      issue.original,
      issue.message,
    ]),
  ]
  /** 开始按计划预览清洗效果。 */
  function startPreview(next: CleaningStep[]) {
    setError('')
    setMessage('')
    try {
      if (current && !current.columns.length)
        throw new Error('请为「' + operationLabel(current.operation) + '」选择处理列。')
      const computed = runCleaning(input, next, !!replayTarget)
      const comparison = compareCleaningPreview(input, computed, result, savedPreview)
      setSteps(next)
      setPreview({ comparison, baseline: state })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法预览，请检查步骤。')
    }
  }
  /** 将用户选中的建议与已保存规则合并，生成可核对的处理预览。 */
  function previewGuide() {
    const baseline = result ? confirmedSteps : []
    const planned = [...baseline, ...inspectionSteps(inspection, chosen, baseline)]
    startPreview(
      planned.map(/* 按步骤标识保留已有人工修正，避免重新预览丢失人工决定。 */ (step) => {
        const staged = steps.find(/* 查找首个满足“标识等于步骤的标识”的记录。 */ (item) => item.id === step.id)?.corrections
        return staged?.length ? { ...step, corrections: staged } : step
      })
    )
  }
  /** 为选中的问题录入修正值。 */
  function correctIssue(issue: CleaningIssue, value: string) {
    if (!preview || locked) throw new Error('预览已关闭，请重新打开。')
    const repaired = correctCleaningIssue(input, steps, issue, value)
    const comparison = compareCleaningPreview(input, repaired.preview, result, savedPreview)
    if (
      comparison.allRows.some(
        /** 检查预览行与原有行的对应关系是否发生变化。 */
        (row, i) =>
          row.inputIndex !== preview.comparison.allRows[i]?.inputIndex ||
          Boolean(row.result) !== Boolean(preview.comparison.allRows[i]?.result)
      ) ||
      comparison.allRows.length !== preview.comparison.allRows.length
    )
      throw new Error('修改会改变保留的记录。请先确认或调整去重步骤，再修改此值。')
    setSteps(repaired.steps)
    setPreview({ ...preview, comparison })
  }
  const corrections = (result ? confirmedSteps : []).flatMap(/* 汇集已保存规则中的人工修正作为历史依据。 */ (step) =>
    (step.corrections ?? []).map(/* 将人工修正记录展开为核对表的单元格明细。 */ (item) => [
      input.sourceRows[item.inputRow - 1] || '输入行 ' + (item.inputRow + 1),
      headers[item.column],
      stepLabel(step),
      item.original,
      item.value,
      item.reason,
    ])
  )
  /** 退出清洗预览并回到编辑流程。 */
  function leavePreview() {
    setPreview(undefined)
    setError('')
    requestAnimationFrame(/* 在下一帧更新，将焦点移到目标控件。 */ () => previewButton.current?.focus())
  }

  if (preview && reviewedPreview) {
    return (
      <CleaningComparison
        input={input}
        fileName={fileName}
        preview={reviewedPreview}
        dateDisplay={dateDisplay}
        steps={steps}
        savedSteps={result || replayTarget ? (state.pipeline ?? []) : []}
        error={error}
        locked={locked}
        onBack={leavePreview}
        onCorrect={correctIssue}
        onReview={confirmReview}
        onRestoreReview={restoreReview}
        onExportIssues={/* 响应 onExportIssues，通知调用方执行 onExport。 */ () => onExport(issueRows, 'xlsx', 'jx-cleaning-issues.xlsx')}
        onApply={/* 响应 onApply，执行当前选定的工作台操作。 */ () =>
          void act(/* 保存预览前再确认历史规则中的手工修正，成功后清理临时选择。 */ async () => {
            if (replayTarget && steps.some(/* 检查是否存在满足“长度”的记录。 */ (step) => step.corrections?.length) &&
                !window.confirm('此流程包含人工修正。请确认预览中的修正内容和对应行均已重新核对，再保存新版本。'))
              return
            await onApply(steps, preview.baseline)
            leavePreview()
            setActive('')
            setSelected([])
            setChosen([])
            setShowOriginal(false)
            setMessage('清洗结果已保存。可直接选择其他列继续处理。')
          })
        }
      />
    )
  }

  const historyControls = !old &&
    (['undo', 'redo'] as const).map(/* 根据是否有可撤销或可重做的结果启用对应按钮。 */ (action) => {
          const label = action === 'undo' ? '撤销执行' : '重做执行'
          return (
            <button
              key={action}
              type="button"
              className="secondary jx-clean-history"
              aria-label={label}
              title={label}
              disabled={locked || dirty || !(action === 'undo' ? result : state.redoId)}
              onClick={/* 点击时，执行当前选定的工作台操作。 */ () => void act(/* 将选定的历史清洗结果恢复到工作区。 */ () => restoreHistory(action))}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path
                  transform={action === 'redo' ? 'translate(24 0) scale(-1 1)' : undefined}
                  d="M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3"
                />
              </svg>
            </button>
          )
        })
  const historyActions = (
    <div className="button-row jx-clean-heading-actions">
      {historyControls}
      <button
        className="secondary"
        disabled={locked || !!replayTarget}
        onClick={/* 进入人工修正或规则编辑，必要时先确认草稿替换。 */ () => {
          if (!old && result) {
            onEditResult()
            return
          }
          if (
            old &&
            (state.draft?.edits.length || state.draft?.previewed) &&
            !window.confirm('人工修正草稿仍保留。执行清洗步骤时会替换原草稿。是否继续？')
          )
            return
          setOld(!old)
        }}
      >
        {old ? '返回新版清洗' : '人工修正'}
      </button>
    </div>
  )

  const reviewedCount = reviewed.length + corrections.length
  const flow = (
    <nav className="card jx-clean-flow" aria-label="清洗步骤">
      <div aria-current={showReview ? 'step' : undefined}>
        <span className="jx-clean-flow-number">{showReview ? '1' : '✓'}</span>
        <strong>处理异常</strong>
        <small>{showReview ? '当前步骤' : reviewedCount ? '已核对 ' + reviewedCount.toLocaleString() + ' 处' : '未发现异常'}</small>
      </div>
      <div aria-current={showReview ? undefined : 'step'}>
        <span className="jx-clean-flow-number">2</span>
        <strong>推荐清洗</strong>
        <small>{showReview ? '待异常处理完成' : '当前步骤'}</small>
      </div>
    </nav>
  )

  /** 核对手工修正产生的结果。 */
  function reviewCorrection(step: CleaningStep, correction: CleaningCorrection) {
    try {
      const prefix = steps.slice(0, steps.indexOf(step))
      const computed = runCleaning(input, prefix, true)
      const row = indexPreviewRows(dataRows(input).length - 1, computed).get(correction.inputRow)
      if (!row) throw new Error('该行在此步骤之前已被移除。请调整顺序，或删除这处人工修正。')
      const original = row[correction.column] ?? null
      const sourceRow = input.sourceRows[correction.inputRow - 1]
      if (!window.confirm('请核对第 ' + (sourceRow || correction.inputRow + 1) + ' 行「' +
          headers[correction.column] + '」。\n当前值：' + String(original ?? '（空白）') +
          '\n修正为：' + String(correction.value || '（空白）') + '\n\n确认继续应用这处人工修正？')) return
      draft(steps.map(/* 转换 steps 中的每一项，按item等于步骤选择对应结果。 */ (item) => item === step
        ? { ...step, corrections: step.corrections?.map(/* 转换 corrections 中的每一项，按entry等于correction选择对应结果。 */ (entry) => entry === correction ? { ...entry, original } : entry) }
        : item))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法核对人工修正。')
    }
  }
  const canEditSteps = !old && !showReview && (!!result || !!replayTarget || stepsChanged)
  const editableIndexes = new Map(result && canEditSteps ? confirmedSteps.map(/* 同时以版本号和步骤标识定位可编辑的当前步骤。 */ (step, index) =>
    [currentHistory?.stepVersions[index] + ':' + step.id, index]
  ) : [])
  const showDraft = canEditSteps && (!!replayTarget || stepsChanged)
  const showPlan = showDraft || currentHistory?.replayed
  const plan = showDraft ? steps : (currentHistory?.steps ?? [])
  const versionNumbers = replayTarget
    ? replayStepVersions(replayTarget.id, new Map(versionHistory.map(/* 按版本标识恢复历史步骤来源，以解释流程重放。 */ (entry) => [entry.data.id, entry])))
    : currentHistory?.stepVersions
  const historicalRows = historyRows.map(/* 转换 historyRows 中的每一项，组装包含索引的记录。 */ (row) => ({
    ...row,
    index: row.step && editableIndexes.get(row.number + ':' + row.step.id),
  }))
  const rows = showPlan
    ? [
      ...(replayTarget || currentHistory?.replayed ? [] : historicalRows.filter(/* 保留满足“行的索引等于undefined”的记录。 */ (row) => row.index === undefined)),
      ...plan.map(/* 为计划中的每一步生成展示项和相应版本号。 */ (step, index) => {
        const savedIndex = showDraft ? confirmedSteps.findIndex(/* 定位首个满足“标识等于步骤的标识”的记录位置。 */ (saved) => saved.id === step.id) : index
        return {
          key: step.id,
          number: versionNumbers?.[savedIndex],
          step,
          label: stepLabel(step) + ' · ' + step.columns.length + ' 列',
          index: canEditSteps ? index : undefined,
        }
      }),
    ]
    : historicalRows

  /** 调整清洗步骤的执行顺序。 */
  function moveStep(index: number, offset: number) {
    const next = [...steps]
    ;[next[index], next[index + offset]] = [next[index + offset], next[index]]
    changePlan(next)
  }

  const stepHistoryTable = (
    <section className="card jx-clean-steps" aria-label="处理步骤">
      <div className="jx-clean-step-heading">
        <h3>处理步骤</h3>
        <div className="jx-clean-version-actions">
          {versionPicker}
          {onRollback && (
            <button type="button" className="secondary" disabled={locked || dirty || !!state.draft?.edits.length} onClick={onRollback}>
              回退并重做
            </button>
          )}
        </div>
      </div>
      {rollbackError && <p className="jx-clean-rollback-error" role="alert">{rollbackError}</p>}
      <div className="jx-clean-step-table">
        <table>
          <thead>
            <tr>
              <th scope="col">序号</th>
              <th scope="col">操作名称</th>
              <th scope="col">保存版本</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {!rows.length && (
              <tr><td colSpan={4}>{replayTarget ? '请从上方添加处理步骤。'
                : input.kind === 'source' ? '原始数据，暂无已执行步骤' : '暂无已执行步骤'}</td></tr>
            )}
            {rows.map(/* 将历史步骤与草稿步骤列在同一表中，区分可编辑项。 */ ({ key, number, step, label, index }, rowIndex) => {
              const disabled = locked || index === undefined
              const stepNumber = rowIndex + 1
              return (
                <tr key={key} data-current-version={number !== undefined && number === currentHistory?.number ? 'true' : undefined}>
                  <td className="jx-clean-step-index">{stepNumber}</td>
                  <td>
                    {step && index !== undefined ? (
                      <button
                        type="button"
                        className="jx-clean-step-name"
                        aria-label={'编辑步骤 ' + stepNumber + ' · ' + label}
                        disabled={locked}
                        onClick={/* 打开此行代表的操作，保留其对应的步骤位置。 */ () => {
                          changePlan(steps)
                          setActive(step.id)
                          setSelected(step.columns)
                        }}
                      >{label}</button>
                    ) : label}
                  </td>
                  <td>{number === undefined
                    ? <span className="jx-clean-step-pending">待执行</span>
                    : <span className="jx-clean-step-version" aria-label={'保存版本 V' + number}>V{number}</span>}</td>
                  <td>
                    <div className="jx-clean-step-actions">
                      <button type="button" className="secondary" aria-label={'上移步骤' + stepNumber}
                        title="上移" disabled={disabled || index === 0}
                        onClick={/* 点击时，计算 索引不等于undefined且moveStep(index, -1)。 */ () => index !== undefined && moveStep(index, -1)}>↑</button>
                      <button type="button" className="secondary" aria-label={'下移步骤' + stepNumber}
                        title="下移" disabled={disabled || index === steps.length - 1}
                        onClick={/* 点击时，计算 索引不等于undefined且moveStep(index, 1)。 */ () => index !== undefined && moveStep(index, 1)}>↓</button>
                      <button type="button" className="secondary" aria-label={'删除步骤' + stepNumber}
                        title="移除" disabled={disabled}
                        onClick={/* 点击时，更新当前清洗计划。 */ () => index !== undefined && changePlan(steps.filter(/* 保留满足“i不等于索引”的记录。 */ (_, i) => i !== index))}>×</button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )

  return (
    <section className="jx-clean-workbench">
      {input.footerRows && (
        <p className="jx-clean-tip">上游合计行仅用于展示，本次清洗不作为明细处理。</p>
      )}
      {old ? (
        <>
          <div className="jx-clean-heading"><h2>人工修正</h2>{historyActions}</div>
          {legacy}
          {stepHistoryTable}
        </>
      ) : showReview ? (
        <>
          {flow}
          {error && <p role="alert" className="jx-clean-error">{error}</p>}
          {message && <p role="status" className="status-note">{message}</p>}
          <CleaningReviewStage
            pending={pending}
            reviewed={reviewed}
            reviews={reviews}
            corrections={corrections}
            headers={headers}
            locked={locked}
            loading={reviewsLoading}
            initialViewReviewed={reviewOpen === 'reviewed'}
            historyActions={result || state.redoId ? historyControls : undefined}
            onKeep={keepAudit}
            onRestore={restoreReview}
            onCorrect={correctAudit}
            onContinue={/* 继续下一步时，更新reviewOpen，更新mode为“guide”。 */ () => {
              setReviewOpen(undefined)
              setMode('guide')
              setError('')
              requestAnimationFrame(/* 在下一帧更新，将焦点移到目标控件。 */ () => previewButton.current?.focus())
            }}
          />
          {stepHistoryTable}
        </>
      ) : (
        <>
          {flow}
          <nav className="card jx-guide-navigation" aria-label="清洗方式">
            <div className="jx-clean-compare-filters">
              {(['guide', 'tools'] as const).map(/* 切换清洗向导和按工具选择两种操作方式。 */ (item) => (
                <button
                  className="secondary"
                  key={item}
                  aria-pressed={mode === item}
                  disabled={locked || ((dirty || !!replayTarget) && mode !== item)}
                  onClick={/* 点击时，更新mode。 */ () => setMode(item)}
                >
                  {item === 'guide' ? '推荐清洗' : '全部工具'}
                </button>
              ))}
            </div>
            <label>
              我想处理
              <select
                aria-label="我想处理"
                value=""
                disabled={locked || (dirty && !replayTarget) || steps.length >= 40}
                onChange={/* 定位所选清洗工具，并切换到对应工具分组。 */ (event) => {
                  const tool = operations.find(/* 查找首个满足“标识等于值”的记录。 */ ({ id }) => id === event.target.value)
                  if (!tool) return
                  setMode('tools')
                  setGroup(tool.group)
                  add(tool.id)
                }}
              >
                <option value="">选择具体工具</option>
                {groups.map(/* 转换 groups 中的每一项，生成optgroup 组件。 */ (label, index) => (
                  <optgroup key={label} label={label}>
                    {operations
                      .filter(/* 保留满足“group等于索引”的记录。 */ (tool) => tool.group === index)
                      .map(/* 列出本工具组当前可选的清洗操作。 */ (tool) => (
                        <option key={tool.id} value={tool.id}>
                          {tool.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            {historyActions}
          </nav>
          {mode === 'tools' && (
            <div className="card jx-clean-tool-browser">
              <div className="jx-clean-category-strip">
                <strong>工具分类</strong>
                <nav className="jx-clean-groups" aria-label="清洗功能分类">
                  {groups.map(/* 转换 groups 中的每一项，生成操作按钮。 */ (label, i) => (
                    <button
                      key={label}
                      className={group === i ? 'selected' : 'secondary'}
                      aria-pressed={group === i}
                      disabled={locked}
                      onClick={/* 点击时，更新group。 */ () => setGroup(i)}
                    >
                      {label}
                      {i === 5 ? ' · 后续' : ''}
                    </button>
                  ))}
                </nav>
              </div>
              <div className="jx-clean-tool-section">
                <strong>
                  {groups[group]} <span>／ 具体工具</span>
                </strong>
                <div className="jx-clean-tools">
                  {operations
                    .filter(/* 保留满足“group等于group”的记录。 */ (item) => item.group === group)
                    .map(/* 列出当前范围内可选择的字段或步骤选项。 */ (item) => (
                      <button
                        className="secondary"
                        aria-pressed={current?.operation === item.id}
                        key={item.id}
                        disabled={locked || !headers.length || (replayTarget ? steps : confirmedSteps).length >= 40}
                        title={item.hint}
                        onClick={/* 点击时，添加一项清洗操作。 */ () => add(item.id)}
                      >
                        <strong>{item.label}</strong>
                        <small>{item.hint}</small>
                      </button>
                    ))}
                  {group === 5 && (
                    <p>多表合并、字段匹配将在第二批接入。单任务合并与匹配按免费规则提供。</p>
                  )}
                </div>
              </div>
            </div>
          )}
          {dirty && (
            <div className="jx-clean-draft jx-clean-pending">
              <span>当前调整尚未执行，预览并确认后保存为新版本。</span>
              <button className="secondary" disabled={locked} onClick={cancelDraft}>
                取消本次操作
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="jx-clean-error">
              {error}
            </p>
          )}
          {message && (
            <p role="status" className="status-note">
              {message}
            </p>
          )}
          {mode === 'guide' ? (
            <CleaningGuide
              inspection={inspection}
              formatDate={/* 按源行列读取旧工作簿的日期显示格式，供预览对照。 */ (row, column, cell) =>
                dateDisplay?.(guideInput.sourceRows[row - 1], column, cell)
              }
              selected={chosen}
              required={required}
              hasResult={!!result}
              locked={locked}
              canPreview={chosen.length > 0}
              previewButton={previewButton}
              onSelect={/* 选定条目时，更新chosen，更新错误信息为“”。 */ (id) => {
                setChosen(
                  chosen.includes(id) ? chosen.filter(/* 保留满足“item不等于标识”的记录。 */ (item) => item !== id) : [...chosen, id]
                )
                setError('')
              }}
              onRequired={/* 响应 onRequired，序列化数据，更新错误信息为“请先确认执行或取消本次操作，再调整必填列。”。 */ (column) => {
                // Keep a returned preview's corrections tied to the rule that produced them.
                if (JSON.stringify(steps) !== JSON.stringify(confirmedSteps)) {
                  setError('请先确认执行或取消本次操作，再调整必填列。')
                  return
                }
                setRequired(
                  required.includes(column)
                    ? required.filter(/* 保留满足“item不等于列”的记录。 */ (item) => item !== column)
                    : [...required, column].sort(/* 比较两项以确定顺序，计算 a 与 b 的差。 */ (a, b) => a - b)
                )
                setError('')
              }}
              reviewedCount={reviewedCount}
              onReview={/* 响应 onReview，更新reviewOpen为“reviewed”。 */ () => setReviewOpen('reviewed')}
              canRescan={!dirty}
              onRescan={/* 刷新检测结果和当前建议，使用新的扫描修订号。 */ () => {
                setInspectionRevision(/* 按原状态更新 InspectionRevision，合并 修订号 和 1。 */ (revision) => revision + 1)
                setMessage('已重新检查当前数据。')
              }}
              onTools={/* 响应 onTools，更新mode为“tools”。 */ () => setMode('tools')}
              onPreview={previewGuide}
            />
          ) : (
            <div className="jx-clean-layout">
              <section className="card jx-clean-table">
                <div className="jx-clean-heading">
                  <p className="jx-clean-tip">
                    {showOriginal ? '原始输入，仅供查看' : result ? '上次执行结果' : replayTarget ? '回退后保留的数据版本' : '原始输入'}
                    {current
                      ? ' · 正在编辑：' + operationLabel(current.operation)
                      : ' · 选列后点击工具，添加下一步'}
                  </p>
                  {(result || replayTarget) && (
                    <button
                      className="secondary"
                      disabled={locked}
                      onClick={/* 点击时，更新showOriginal。 */ () => setShowOriginal(!showOriginal)}
                    >
                      {showOriginal ? '返回清洗结果' : '查看原始数据'}
                    </button>
                  )}
                </div>
                <div className="jx-clean-columns">
                  {headers.map(/* 转换 headers 中的每一项，生成带标签的控件。 */ (label, i) => (
                    <label key={i}>
                      <input
                        type="checkbox"
                        disabled={locked || current?.operation === 'removeEmptyRows' || current?.operation === 'manualCorrection'}
                        checked={selected.includes(i)}
                        onChange={/* 输入或选择改变时，切换操作涉及的列。 */ () => toggleColumn(i)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <DataPreview
                  rows={displayedVersion.rows}
                  pageSize={20}
                  renderCell={/* 渲染工作表单元格并保留原始格式与异常提示。 */ (row, column, cell) => (
                    <span className={selected.includes(column) ? 'jx-clean-selected-cell' : ''}>
                      {dateDisplay?.(displayedVersion.sourceRows[row - 1], column, cell) ??
                        String(cell ?? '')}
                    </span>
                  )}
                />
              </section>
              <aside className="card jx-clean-plan">
                {current ? (
                  <StepEditor
                    step={current}
                    headers={headers}
                    disabled={locked}
                    onReviewCorrection={replayTarget || current.operation === 'manualCorrection'
                      ? /* 核对手工修正产生的结果。 */ (correction) => reviewCorrection(current, correction)
                      : undefined}
                    onChange={/* 输入或选择改变时，更新当前清洗计划，为规则编辑创建临时配置。 */ (next) => {
                      if (next.operation === 'manualCorrection' && !next.corrections?.length) {
                        changePlan(steps.filter(/* 删除当前选中的步骤，保留其余处理顺序。 */ (step) => step.id !== next.id))
                        return
                      }
                      draft(
                        steps.map(/* 用已编辑的规则替换同标识步骤，保留其余规则。 */ (step) =>
                          step.id === next.id ? withColumns(next, next.columns) : step
                        )
                      )
                      setSelected(next.columns)
                    }}
                  />
                ) : (
                  <>
                    <h3>{result ? '继续整理其他列' : '从一个操作开始'}</h3>
                    <p>
                      {dirty ? '处理步骤有调整，请预览并确认。' : '选择处理列，再点击上方操作。'}
                    </p>
                    <p className="jx-clean-policy">空白不默认填0；原始数据保留；所有变化先预览。</p>
                  </>
                )}
                <button
                  ref={previewButton}
                  disabled={locked || (!steps.length && !dirty)}
                  onClick={/* 点击时，开始按计划预览清洗效果。 */ () => startPreview(steps)}
                >
                  预览变更
                </button>
              </aside>
            </div>
          )}
          {stepHistoryTable}
          {corrections.length > 0 && (
            <details className="card">
              <summary>人工修改记录 · {corrections.length} 处</summary>
              <DataPreview
                rows={[
                  ['来源行', '字段', '处理步骤', '修改前', '填写值', '原异常原因'],
                  ...corrections,
                ]}
              />
            </details>
          )}
          <footer className="card jx-clean-footer">
            <span>
              {replayTarget ? '已回退，等待重新执行' : dirty ? '有步骤待执行' : result ? '结果已保存' : input.kind === 'source' ? '原始数据' : '已保存的数据版本'} ·
              不自动删除未选规则的记录
            </span>
            <div className="jx-clean-footer-actions">
              {result && !dirty && (
                <button className="secondary" disabled={locked} onClick={onContinue}>
                  用结果继续清洗
                </button>
              )}
              <TableExport
                label="导出当前工作表为"
                disabled={locked || dirty}
                onExport={/* 确认导出时，通知调用方执行 onExport。 */ (format) => onExport((result ?? replayTarget ?? input).rows, format)}
              />
            </div>
          </footer>

        </>
      )}
    </section>
  )
}
