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

function reviewLookup(
  reviews: CleaningReviews,
  steps: CleaningStep[],
  rowIdentity: (inputRow: number) => string | number
) {
  return (issue: CleaningIssue, displayed: Cell) => {
    const step = steps[issue.step - 1]
    if (!step || !reviews.size) return undefined
    const key = reviewKey(rowIdentity(issue.inputRow), issue, step, displayed)
    const batch = reviews.get(key)
    return batch === undefined ? undefined : { key, batch }
  }
}

function withColumns(step: CleaningStep, columns: number[]) {
  return {
    ...step,
    columns,
    ...(step.corrections && {
      corrections: step.corrections.filter((item) => columns.includes(item.column)),
    }),
  }
}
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
  const currentHistory = versionHistory.find(({ data }) => data.id === currentVersionId)
  const historyRows = versionHistory
    .filter(({ data, number }) => data.kind === 'cleaning' && currentHistory && number <= currentHistory.number)
    .flatMap<{ key: string; number: number; step?: CleaningStep; label: string }>(({ data, number, label, savedSteps }) => savedSteps.length
      ? savedSteps.map((step) => ({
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
    () =>
      state.pipeline
        ?.slice()
        .reverse()
        .find((step) => step.operation === 'required')?.columns ?? []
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
    (cell, i) => String(cell ?? '') || '第' + (i + 1) + '列'
  )
  const current = steps.find((step) => step.id === active)
  const stepsChanged = JSON.stringify(steps) !== JSON.stringify(confirmedSteps)
  const dirty = chosen.length > 0 || stepsChanged
  const rowIdentity = useMemo(() => reviewRowIdentity(input, reviewSource), [input, reviewSource])
  const reviewsLoading = false
  const guideInput = result ?? replayTarget ?? input
  const displayedVersion = showOriginal ? input : guideInput
  const dateDisplay = useDateDisplay(sourceBytes, fileName, input.sheetName)
  const locked = busy || working || reviewsLoading
  const savedPreview = useMemo(() => {
    if (!result || !state.pipeline?.length) return undefined
    try {
      return runCleaning(input, state.pipeline)
    } catch {
      return undefined
    }
  }, [input, state.pipeline, result])
  const inspection = useMemo(
    () => inspectCleaning(guideInput, required, input.rows[0]?.length ?? 0, String(inspectionRevision)),
    [guideInput, input, inspectionRevision, required]
  )
  const audit = useMemo(
    () => old || replayTarget ? [] : cleaningAudit(input, guideInput, inspection, savedPreview, state.pipeline ?? [], rowIdentity),
    [old, replayTarget, input, guideInput, inspection, savedPreview, state.pipeline, rowIdentity]
  )
  const pending = audit.filter((item) => !reviews.has(item.key))
  const reviewed = audit.filter((item) => reviews.has(item.key))
  const showReview = !replayTarget && (reviewsLoading || !!reviewOpen || pending.length > 0)

  const reviewedPreview = useMemo(
    () => preview && separateReviewedIssues(preview.comparison, reviewLookup(reviews, steps, rowIdentity)),
    [preview, reviews, rowIdentity, steps]
  )
  const evidenceIssues = reviewedPreview?.issues ?? []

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

  function updateReviews(change: (next: Map<string, string | null>) => void) {
    return runLocked(async () => {
      await onReviews(change)
    })
  }

  function keepReviewKeys(keys: string[], batch: string | null) {
    return updateReviews((next) => {
      if (keys.some((key) => next.has(key)))
        throw new Error('核对状态已变化，请重新选择。')
      for (const key of keys) next.set(key, batch)
    })
  }

  function keepAudit(items: AuditIssue[], batch: string | null) {
    const current = new Set(pending.map((item) => item.key))
    if (!items.length || items.some((item) => !current.has(item.key)))
      throw new Error('待核对记录已变化，请重新选择。')
    setReviewOpen('pending')
    return keepReviewKeys(items.map((item) => item.key), batch)
  }

  function correctAudit(item: AuditIssue, value: string) {
    return runLocked(async () => {
      const record = pending.find((candidate) => candidate.key === item.key)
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
        repaired.preview.sourceRows.some((row, i) => row !== guideInput.sourceRows[i]) ||
        after.some((row, i) => row.some((cell, col) => cell !== (before[i][col] ?? null) &&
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

  function confirmReview(issues: CleaningIssue[], batch: string | null) {
    if (!reviewedPreview || locked) throw new Error('预览已关闭，请重新打开。')
    const rows = new Map(reviewedPreview.issueRows.map((row) => [row.inputIndex, row]))
    const keys = issues.map((issue) => {
      const row = rows.get(issue.inputRow)
      const step = steps[issue.step - 1]
      if (!step || !row?.result || !row.issues?.get(issue.column)?.includes(issue))
        throw new Error('待核对记录已变化，请重新选择。')
      return reviewKey(rowIdentity(issue.inputRow), issue, step, row.result[issue.column] ?? null)
    })
    return keepReviewKeys(keys, batch)
  }
  function restoreReview(key: string, batch?: string) {
    if (locked) throw new Error('正在处理，请稍后重试。')
    return updateReviews((next) => {
      if (!batch) next.delete(key)
      else for (const [entry, group] of next) if (group === batch) next.delete(entry)
    })
  }
  function draft(next: CleaningStep[]) {
    setSteps(next)
    setPreview(undefined)
    setError('')
    setMessage('')
  }
  function add(operation: CleaningOperation) {
    const suggested = headers.findIndex((label) =>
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
        ? headers.map((_, i) => i)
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
      operation === 'removeEmptyRows' ? headers.map((_, i) => i) : columns
    )
    draft([...(replayTarget ? steps : confirmedSteps), step])
    setActive(step.id)
    setSelected(step.columns)
  }
  function cancelDraft() {
    draft(confirmedSteps)
    setActive('')
    setSelected([])
    setChosen([])
  }
  function changePlan(next: CleaningStep[]) {
    setMode('tools')
    setChosen([])
    draft(next)
    setActive('')
    setSelected([])
  }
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
  async function restoreHistory(action: 'undo' | 'redo') {
    await onHistory(action)
    setActive('')
    setSelected([])
    setShowOriginal(false)
    setChosen([])
  }
  function toggleColumn(column: number) {
    const next = selected.includes(column)
      ? selected.filter((c) => c !== column)
      : [...selected, column].sort((a, b) => a - b)
    setSelected(next)
    if (current)
      draft(steps.map((step) => (step.id === current.id ? withColumns(step, next) : step)))
  }
  const issueRows: Cell[][] = [
    ['来源行', '字段', '步骤', '原始内容', '问题'],
    ...evidenceIssues.map((issue) => [
      issue.row || '结果行' + (issue.inputRow + 1),
      headers[issue.column],
      issue.step,
      issue.original,
      issue.message,
    ]),
  ]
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
  function previewGuide() {
    const baseline = result ? confirmedSteps : []
    const planned = [...baseline, ...inspectionSteps(inspection, chosen, baseline)]
    startPreview(
      planned.map((step) => {
        const staged = steps.find((item) => item.id === step.id)?.corrections
        return staged?.length ? { ...step, corrections: staged } : step
      })
    )
  }
  function correctIssue(issue: CleaningIssue, value: string) {
    if (!preview || locked) throw new Error('预览已关闭，请重新打开。')
    const repaired = correctCleaningIssue(input, steps, issue, value)
    const comparison = compareCleaningPreview(input, repaired.preview, result, savedPreview)
    if (
      comparison.allRows.some(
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
  const corrections = (result ? confirmedSteps : []).flatMap((step) =>
    (step.corrections ?? []).map((item) => [
      input.sourceRows[item.inputRow - 1] || '输入行 ' + (item.inputRow + 1),
      headers[item.column],
      stepLabel(step),
      item.original,
      item.value,
      item.reason,
    ])
  )
  function leavePreview() {
    setPreview(undefined)
    setError('')
    requestAnimationFrame(() => previewButton.current?.focus())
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
        onExportIssues={() => onExport(issueRows, 'xlsx', 'jx-cleaning-issues.xlsx')}
        onApply={() =>
          void act(async () => {
            if (replayTarget && steps.some((step) => step.corrections?.length) &&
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
    (['undo', 'redo'] as const).map((action) => {
          const label = action === 'undo' ? '撤销执行' : '重做执行'
          return (
            <button
              key={action}
              type="button"
              className="secondary jx-clean-history"
              aria-label={label}
              title={label}
              disabled={locked || dirty || !(action === 'undo' ? result : state.redoId)}
              onClick={() => void act(() => restoreHistory(action))}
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
        onClick={() => {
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
      draft(steps.map((item) => item === step
        ? { ...step, corrections: step.corrections?.map((entry) => entry === correction ? { ...entry, original } : entry) }
        : item))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法核对人工修正。')
    }
  }
  const canEditSteps = !old && !showReview && (!!result || !!replayTarget || stepsChanged)
  const editableIndexes = new Map(result && canEditSteps ? confirmedSteps.map((step, index) =>
    [currentHistory?.stepVersions[index] + ':' + step.id, index]
  ) : [])
  const showDraft = canEditSteps && (!!replayTarget || stepsChanged)
  const showPlan = showDraft || currentHistory?.replayed
  const plan = showDraft ? steps : (currentHistory?.steps ?? [])
  const versionNumbers = replayTarget
    ? replayStepVersions(replayTarget.id, new Map(versionHistory.map((entry) => [entry.data.id, entry])))
    : currentHistory?.stepVersions
  const historicalRows = historyRows.map((row) => ({
    ...row,
    index: row.step && editableIndexes.get(row.number + ':' + row.step.id),
  }))
  const rows = showPlan
    ? [
      ...(replayTarget || currentHistory?.replayed ? [] : historicalRows.filter((row) => row.index === undefined)),
      ...plan.map((step, index) => {
        const savedIndex = showDraft ? confirmedSteps.findIndex((saved) => saved.id === step.id) : index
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
            {rows.map(({ key, number, step, label, index }, rowIndex) => {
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
                        onClick={() => {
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
                        onClick={() => index !== undefined && moveStep(index, -1)}>↑</button>
                      <button type="button" className="secondary" aria-label={'下移步骤' + stepNumber}
                        title="下移" disabled={disabled || index === steps.length - 1}
                        onClick={() => index !== undefined && moveStep(index, 1)}>↓</button>
                      <button type="button" className="secondary" aria-label={'删除步骤' + stepNumber}
                        title="移除" disabled={disabled}
                        onClick={() => index !== undefined && changePlan(steps.filter((_, i) => i !== index))}>×</button>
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
            onContinue={() => {
              setReviewOpen(undefined)
              setMode('guide')
              setError('')
              requestAnimationFrame(() => previewButton.current?.focus())
            }}
          />
          {stepHistoryTable}
        </>
      ) : (
        <>
          {flow}
          <nav className="card jx-guide-navigation" aria-label="清洗方式">
            <div className="jx-clean-compare-filters">
              {(['guide', 'tools'] as const).map((item) => (
                <button
                  className="secondary"
                  key={item}
                  aria-pressed={mode === item}
                  disabled={locked || ((dirty || !!replayTarget) && mode !== item)}
                  onClick={() => setMode(item)}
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
                onChange={(event) => {
                  const tool = operations.find(({ id }) => id === event.target.value)
                  if (!tool) return
                  setMode('tools')
                  setGroup(tool.group)
                  add(tool.id)
                }}
              >
                <option value="">选择具体工具</option>
                {groups.map((label, index) => (
                  <optgroup key={label} label={label}>
                    {operations
                      .filter((tool) => tool.group === index)
                      .map((tool) => (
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
                  {groups.map((label, i) => (
                    <button
                      key={label}
                      className={group === i ? 'selected' : 'secondary'}
                      aria-pressed={group === i}
                      disabled={locked}
                      onClick={() => setGroup(i)}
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
                    .filter((item) => item.group === group)
                    .map((item) => (
                      <button
                        className="secondary"
                        aria-pressed={current?.operation === item.id}
                        key={item.id}
                        disabled={locked || !headers.length || (replayTarget ? steps : confirmedSteps).length >= 40}
                        title={item.hint}
                        onClick={() => add(item.id)}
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
              formatDate={(row, column, cell) =>
                dateDisplay?.(guideInput.sourceRows[row - 1], column, cell)
              }
              selected={chosen}
              required={required}
              hasResult={!!result}
              locked={locked}
              canPreview={chosen.length > 0}
              previewButton={previewButton}
              onSelect={(id) => {
                setChosen(
                  chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id]
                )
                setError('')
              }}
              onRequired={(column) => {
                // Keep a returned preview's corrections tied to the rule that produced them.
                if (JSON.stringify(steps) !== JSON.stringify(confirmedSteps)) {
                  setError('请先确认执行或取消本次操作，再调整必填列。')
                  return
                }
                setRequired(
                  required.includes(column)
                    ? required.filter((item) => item !== column)
                    : [...required, column].sort((a, b) => a - b)
                )
                setError('')
              }}
              reviewedCount={reviewedCount}
              onReview={() => setReviewOpen('reviewed')}
              canRescan={!dirty}
              onRescan={() => {
                setInspectionRevision((revision) => revision + 1)
                setMessage('已重新检查当前数据。')
              }}
              onTools={() => setMode('tools')}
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
                      onClick={() => setShowOriginal(!showOriginal)}
                    >
                      {showOriginal ? '返回清洗结果' : '查看原始数据'}
                    </button>
                  )}
                </div>
                <div className="jx-clean-columns">
                  {headers.map((label, i) => (
                    <label key={i}>
                      <input
                        type="checkbox"
                        disabled={locked || current?.operation === 'removeEmptyRows' || current?.operation === 'manualCorrection'}
                        checked={selected.includes(i)}
                        onChange={() => toggleColumn(i)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <DataPreview
                  rows={displayedVersion.rows}
                  pageSize={20}
                  renderCell={(row, column, cell) => (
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
                      ? (correction) => reviewCorrection(current, correction)
                      : undefined}
                    onChange={(next) => {
                      if (next.operation === 'manualCorrection' && !next.corrections?.length) {
                        changePlan(steps.filter((step) => step.id !== next.id))
                        return
                      }
                      draft(
                        steps.map((step) =>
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
                  onClick={() => startPreview(steps)}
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
                onExport={(format) => onExport((result ?? replayTarget ?? input).rows, format)}
              />
            </div>
          </footer>

        </>
      )}
    </section>
  )
}
