import { useEffect, useMemo, useRef, useState } from 'react'
import type { UIEvent } from 'react'
import type { DataVersion } from '../domain/project'
import type { Cell, DateDisplayLookup } from '../domain/spreadsheet'
import { CorrectionForm } from './CorrectionForm'
import { operationLabel, stepLabel } from './catalog'
import type { CleaningReviewPreview } from './comparison'
import type { CleaningIssue, CleaningStep } from './types'

const pageSize = 50
const filters = ['全部记录', '只看变更', '只看异常', '已核对'] as const
type Filter = (typeof filters)[number]

function cellText(value: Cell | undefined) {
  return value === null || value === undefined || value === '' ? '空白' : String(value)
}

export function CleaningComparison({
  input,
  fileName,
  preview,
  dateDisplay,
  steps,
  savedSteps,
  error,
  locked,
  onBack,
  onCorrect,
  onReview,
  onRestoreReview,
  onApply,
  onExportIssues,
}: {
  input: DataVersion
  fileName: string
  preview: CleaningReviewPreview
  dateDisplay?: DateDisplayLookup
  steps: CleaningStep[]
  savedSteps: CleaningStep[]
  error: string
  locked: boolean
  onCorrect: (issue: CleaningIssue, value: string) => void
  onReview: (issues: CleaningIssue[], batch: string | null) => Promise<void>
  onRestoreReview: (key: string, batch?: string) => Promise<void>
  onBack: () => void
  onApply: () => void
  onExportIssues: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const before = useRef<HTMLDivElement>(null)
  const after = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const batchDialog = useRef<HTMLDialogElement>(null)
  const [reviewError, setReviewError] = useState('')
  const [column, setColumn] = useState<number>()
  const [batchSelection, setBatchSelection] = useState<CleaningIssue[]>()
  const [activeBatch, setActiveBatch] = useState<string>()
  const batchSourceRows = batchSelection?.length && batchSelection.length <= 5
    ? [...new Set(batchSelection.map((issue) => issue.row || '#' + issue.inputRow))]
    : undefined
  const [editing, setEditing] = useState<
    { issue: CleaningIssue; value: string; error: string } | undefined
  >()
  const [filter, setFilter] = useState<Filter>('全部记录')
  const [page, setPage] = useState(0)
  const editedSteps = useMemo(
    () => steps.filter((step, index) => JSON.stringify(step) !== JSON.stringify(savedSteps[index])),
    [steps, savedSteps]
  )
  const removedSteps = savedSteps.filter((step) => !steps.some((next) => next.id === step.id))
  const affectedColumns = new Set(editedSteps.flatMap((step) => step.columns))
  const { allRows, changedRows, issueRows, reviewedRows, reviewed, unchangedCount } = preview
  const columnsWithIssues = new Map<number, CleaningIssue[]>()
  for (const row of issueRows) {
    if (!row.result) continue
    for (const [field, issues] of row.issues ?? []) {
      const records = columnsWithIssues.get(field) ?? []
      for (const issue of issues) records.push(issue)
      columnsWithIssues.set(field, records)
    }
  }
  const selectedIssues = column === undefined ? undefined : columnsWithIssues.get(column)
  const batchGroups = new Map<string, { column: number; count: number }>()
  for (const [issue, entry] of reviewed) {
    if (entry.batch === null) continue
    const group = batchGroups.get(entry.batch) ?? { column: issue.column, count: 0 }
    group.count++
    batchGroups.set(entry.batch, group)
  }
  const selectedBatch = activeBatch && batchGroups.has(activeBatch)
    ? activeBatch
    : batchGroups.keys().next().value
  const batchGroup = selectedBatch ? batchGroups.get(selectedBatch) : undefined
  const columnLabel = (field: number) => String(preview.afterHeaders[field] || '第 ' + (field + 1) + ' 列')
  const visibleRows = {
    '全部记录': allRows,
    '只看变更': changedRows,
    '只看异常': selectedIssues && column !== undefined ? issueRows.filter((row) => row.issues?.has(column)) : issueRows,
    '已核对': reviewedRows,
  }[filter]
  const totalPages = Math.max(1, Math.ceil(visibleRows.length / pageSize))
  const currentPage = Math.min(page, totalPages - 1)
  const pageRows = visibleRows.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  const correctionCount = steps.reduce((total, step) => {
    const saved = savedSteps.find((item) => item.id === step.id)?.corrections ?? []
    return (
      total +
      (step.corrections ?? []).filter(
        (item) =>
          !saved.some(
            (previous) =>
              previous.inputRow === item.inputRow &&
              previous.column === item.column &&
              previous.value === item.value
          )
      ).length
    )
  }, 0)

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [])

  const isEditing = !!editing
  useEffect(() => {
    if (isEditing && !dialog.current?.open) dialog.current?.showModal()
  }, [isEditing])

  function selectFilter(next: Filter) {
    setFilter(next)
    setColumn(undefined)
    setPage(0)
    resetScroll()
  }

  async function restore(key: string, batch?: string) {
    try {
      await onRestoreReview(key, batch)
      setReviewError('')
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : '无法恢复待核对状态，请重试。')
    }
  }

  async function keepIssue(issue: CleaningIssue) {
    try {
      await onReview([issue], null)
      setReviewError('')
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : '无法保存核对状态。')
    }
  }

  async function confirmBatch() {
    if (!batchSelection) return
    try {
      const batch = crypto.randomUUID()
      await onReview(batchSelection, batch)
      setActiveBatch(batch)
      setReviewError('')
      batchDialog.current?.close()
      selectFilter('已核对')
    } catch (cause) {
      batchDialog.current?.close()
      setReviewError(cause instanceof Error ? cause.message : '无法保存核对状态。')
    }
  }

  function resetScroll() {
    if (before.current) before.current.scrollTop = 0
    if (after.current) after.current.scrollTop = 0
  }

  function syncScroll(event: UIEvent<HTMLDivElement>, isResult: boolean) {
    const other = (isResult ? before : after).current
    const { scrollTop } = event.currentTarget
    if (other && Math.abs(other.scrollTop - scrollTop) >= 1) other.scrollTop = scrollTop
  }

  function renderRestoreActions(row: CleaningReviewPreview['allRows'][number]) {
    const issues = [...(row.reviewed?.values() ?? [])].flat()
    if (!issues.length) return null
    const rowLabel = '恢复待核对：来源行 ' + (row.sourceRow || row.inputIndex)
    if (issues.length === 1) {
      const issue = issues[0]
      const entry = reviewed.get(issue)
      return entry && (
        <button
          type="button"
          className="secondary jx-clean-restore-review"
          aria-label={rowLabel + '，' + columnLabel(issue.column)}
          title={columnLabel(issue.column) + ' · ' + issue.message}
          disabled={locked}
          onClick={() => void restore(entry.key)}
        >
          恢复待核对
        </button>
      )
    }
    return (
      <select
        className="jx-clean-restore-review"
        aria-label={rowLabel}
        value=""
        disabled={locked}
        onChange={(event) => {
          const issue = issues[Number(event.currentTarget.value)]
          const entry = issue && reviewed.get(issue)
          if (entry) void restore(entry.key)
        }}
      >
        <option value="">选择要恢复的异常</option>
        {issues.map((issue, index) => (
          <option key={index} value={index}>{columnLabel(issue.column)} · {issue.message}</option>
        ))}
      </select>
    )
  }

  function renderTable(isResult: boolean) {
    const columns = isResult ? preview.afterHeaders : preview.beforeHeaders
    const showReviewActions = isResult && filter === '已核对'
    const colSpan = columns.length + 1 + Number(showReviewActions)
    const title = isResult ? '清洗结果预览' : preview.hasSavedResult ? '上次执行结果' : '原始表'
    return (
      <section className="card jx-clean-compare-pane">
        <header>
          <span
            className={'jx-clean-pane-icon' + (isResult ? ' jx-clean-accent' : '')}
            aria-hidden="true"
          >
            {isResult ? '✓' : '▦'}
          </span>
          <div>
            <h3>{title}</h3>
            <p>
              {isResult
                ? '确认执行后保存'
                : preview.hasSavedResult
                  ? '已保存 · 本次处理前'
                  : '首次处理前的数据'}
            </p>
          </div>
          <span className={'jx-clean-pane-tag' + (isResult ? ' jx-clean-accent' : '')}>
            {isResult ? '待执行' : '只读'}
          </span>
        </header>
        <div
          className="jx-clean-compare-scroll"
          aria-label={title + '数据表'}
          tabIndex={0}
          ref={isResult ? after : before}
          onScroll={(event) => syncScroll(event, isResult)}
        >
          <table style={{ minWidth: 68 + columns.length * 105 + (showReviewActions ? 110 : 0) }}>
            <colgroup>
              <col className="jx-clean-row-number" />
              {columns.map((_, index) => (
                <col key={index} />
              ))}
              {showReviewActions && <col className="jx-clean-review-action-column" />}
            </colgroup>
            <thead>
              <tr>
                <th scope="col">来源行</th>
                {columns.map((name, index) => (
                  <th
                    key={index}
                    scope="col"
                    title={String(name || '无标题')}
                    className={affectedColumns.has(index) ? 'jx-clean-accent' : undefined}
                  >
                    {String(name || '无标题')}
                  </th>
                ))}
                {showReviewActions && <th scope="col">核对操作</th>}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => {
                const record = isResult ? row.result : row.cells
                return (
                  <tr key={row.inputIndex} data-input-row={row.inputIndex}>
                    <th scope="row" title={row.sourceRow ? undefined : '当前输入表内的行号'}>
                      {row.sourceRow || '#' + (row.inputIndex + 1)}
                    </th>
                    {!record ? (
                      <td colSpan={colSpan - 1} className="jx-clean-removed">
                        {isResult ? '本次将移除此行' : '上次结果中没有此行'}
                        {row.issues ? ' · 此行也有异常，见异常明细' : ''}
                      </td>
                    ) : (
                      columns.map((_, column) => {
                        const cell = record[column]
                        const issues = isResult ? row.issues?.get(column) : undefined
                        const issue = filter === '已核对' ? undefined : issues?.[0]
                        const reviewedIssue = isResult ? row.reviewed?.get(column)?.[0] : undefined
                        const entry = reviewedIssue && reviewed.get(reviewedIssue)
                        const dateText = isResult
                          ? undefined
                          : dateDisplay?.(row.sourceRow, column, cell)
                        const text = dateText ?? cellText(cell)
                        const details = (isResult && filter === '已核对' ? row.reviewed?.get(column) : issues)
                          ?.map(
                            (item) =>
                              '步骤 ' +
                              item.step +
                              ' · ' +
                              item.message +
                              '（该步输入 ' +
                              cellText(item.original) +
                              '）'
                          )
                          .join('\n')
                        return (
                          <td
                            key={column}
                            title={details ? text + '\n' + details : text}
                            className={
                              issue
                                ? 'jx-clean-issue-cell'
                                : entry
                                  ? 'jx-clean-reviewed-cell'
                                  : isResult && row.changed?.has(column)
                                    ? 'jx-clean-accent'
                                    : undefined
                            }
                          >
                            {issue ? (
                              <>
                                <button
                                  type="button"
                                  className="jx-clean-edit-cell"
                                  disabled={locked}
                                  aria-label={`修改异常：来源行 ${row.sourceRow || row.inputIndex + 1}，${String(columns[column] || '第 ' + (column + 1) + ' 列')}`}
                                  onClick={() => {
                                    setEditing({
                                      issue,
                                      value: String(issue.original ?? ''),
                                      error: '',
                                    })
                                  }}
                                >
                                  <span>
                                    <span aria-hidden="true">⚠ </span>
                                    {text}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  className="jx-clean-keep-cell"
                                  disabled={locked}
                                  aria-label={`保留原值：来源行 ${row.sourceRow || row.inputIndex + 1}，${columnLabel(column)}`}
                                  onClick={() => void keepIssue(issue)}
                                >
                                  保留原值
                                </button>
                              </>
                            ) : entry ? (
                              <>
                                <span>{text}</span>
                                <small>✓ 已核对</small>
                              </>
                            ) : (
                              <span
                                className={
                                  cell == null || cell === '' ? 'jx-clean-empty-cell' : undefined
                                }
                              >
                                {text}
                              </span>
                            )}
                          </td>
                        )
                      })
                    )}
                    {showReviewActions && record && (
                      <td>
                        {renderRestoreActions(row)}
                      </td>
                    )}
                  </tr>
                )
              })}
              {!pageRows.length && (
                <tr>
                  <td colSpan={colSpan}>没有符合条件的记录。</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    )
  }

  const metrics = [
    ['全部记录', allRows.length],
    ['本次变更', changedRows.length],
    ['未变更', unchangedCount],
    ['异常记录', issueRows.length],
  ] as const
  const stepSummary =
    [
      ...editedSteps.map((step) => stepLabel(step) + (step.format ? ' → ' + step.format : '')),
      ...removedSteps.map((step) => '移除' + operationLabel(step.operation)),
    ].join(' / ') || '步骤未调整'

  return (
    <section className="jx-clean-workbench jx-clean-preview" aria-labelledby="clean-preview-title">
      <header className="jx-clean-heading">
        <div>
          <p className="eyebrow">清洗预览</p>
          <h2 id="clean-preview-title" ref={heading} tabIndex={-1}>
            预览变更
          </h2>
          <p className="jx-clean-tip">左右对照每一行，核对后再执行。</p>
        </div>
      </header>
      <div className="card jx-clean-compare-meta">
        <strong>
          {fileName} · {input.sheetName}
        </strong>
        <span title={stepSummary}>本次调整 · {stepSummary}</span>
      </div>
      <div className="card jx-clean-metrics">
        {metrics.map(([label, count]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>
              {count.toLocaleString()} <small>行</small>
            </strong>
          </div>
        ))}
      </div>
      <div className="jx-clean-compare-toolbar">
        <div className="jx-clean-compare-filters" aria-label="筛选预览">
          {filters.map((label, index) => (
            <button
              key={label}
              type="button"
              className="secondary"
              aria-pressed={filter === label}
              onClick={() => selectFilter(label)}
            >
              {label} <b>{[allRows.length, changedRows.length, issueRows.length, reviewed.size][index].toLocaleString()}</b>
            </button>
          ))}
        </div>
        <span>↕ 按来源行对齐 · 上下同步滚动</span>
        <button
          className="secondary"
          disabled={locked || !preview.issues.length}
          onClick={onExportIssues}
        >
          ↓ 导出异常明细
        </button>
      </div>
      {filter === '只看异常' && columnsWithIssues.size > 0 && (
        <div className="card jx-clean-review-toolbar">
          <label>
            <strong>按列核对</strong>
            <select
              aria-label="选择异常列"
              value={selectedIssues ? column : ''}
              disabled={locked}
              onChange={(event) => {
                const value = event.currentTarget.value
                setColumn(value === '' ? undefined : Number(value))
                setPage(0)
                resetScroll()
              }}
            >
              <option value="">选择异常列</option>
              {[...columnsWithIssues].sort(([a], [b]) => a - b).map(([field, issues]) => (
                <option value={field} key={field}>
                  {columnLabel(field)} · {issues.length.toLocaleString()} 处待核对
                </option>
              ))}
            </select>
          </label>
          {selectedIssues && <span>当前选中 {selectedIssues.length.toLocaleString()} 处异常</span>}
          <button
            type="button"
            disabled={locked || !selectedIssues}
            onClick={() => {
              setBatchSelection(selectedIssues)
              batchDialog.current?.showModal()
            }}
          >
            批量确认保留原值
          </button>
        </div>
      )}
      <div className="jx-clean-compare-grid">
        {renderTable(false)}
        {renderTable(true)}
      </div>
      {filter === '已核对' && selectedBatch && batchGroup && (
        <div className="card jx-clean-review-toolbar jx-clean-reviewed-batch">
          {batchGroups.size > 1 && (
            <select
              aria-label="选择核对批次"
              value={selectedBatch}
              onChange={(event) => setActiveBatch(event.currentTarget.value)}
            >
              {[...batchGroups].map(([batch, group], index) => (
                <option key={batch} value={batch}>
                  {columnLabel(group.column)} · 批次 {index + 1} · {group.count.toLocaleString()} 处
                </option>
              ))}
            </select>
          )}
          <strong>✓ {columnLabel(batchGroup.column)}列本批已核对 {batchGroup.count.toLocaleString()} 处</strong>
          <span>原值已保留</span>
          <button type="button" className="secondary" disabled={locked} onClick={() => void restore('', selectedBatch)}>
            撤回本批核对
          </button>
        </div>
      )}
      <div className="jx-clean-compare-legend">
        <span>
          共 {visibleRows.length.toLocaleString()} 行 · 两侧筛选同步
          {totalPages > 1 && ' · 第 ' + (currentPage + 1) + ' / ' + totalPages + ' 页'}
        </span>
        {totalPages > 1 && (
          <div className="button-row">
            <button
              className="secondary"
              disabled={currentPage === 0}
              onClick={() => {
                setPage(currentPage - 1)
                resetScroll()
              }}
            >
              上一页
            </button>
            <button
              className="secondary"
              disabled={currentPage + 1 === totalPages}
              onClick={() => {
                setPage(currentPage + 1)
                resetScroll()
              }}
            >
              下一页
            </button>
          </div>
        )}
        <div>
          <span className="jx-clean-swatch jx-clean-accent" />
          已变更
        </div>
        <div>
          <span className="jx-clean-swatch jx-clean-issue-cell" />
          异常
        </div>
      </div>
      {(error || reviewError) && (
        <p role="alert" className="jx-clean-error">
          {reviewError || error}
        </p>
      )}
      <footer className="card jx-clean-footer jx-clean-compare-footer">
        <span>
          {preview.issues.length > 0 ? (
            <>
              <strong>⚠ {issueRows.length.toLocaleString()} 行有异常</strong>
              ，失败的步骤保留该步输入值。
            </>
          ) : (
            '预览完成，确认后保存结果。'
          )}
          {reviewed.size > 0 && ' · ' + reviewed.size.toLocaleString() + ' 处已核对'}
          {correctionCount > 0 && ' · ' + correctionCount.toLocaleString() + ' 处人工修改待保存'}
          {preview.removedRows > 0 && ' · 本次移除 ' + preview.removedRows.toLocaleString() + ' 行'}
          {preview.addedRows > 0 && ' · 本次恢复 ' + preview.addedRows.toLocaleString() + ' 行'}
        </span>
        <div className="button-row jx-clean-compare-actions">
          <button disabled={locked} onClick={onApply}>
            {locked ? '正在保存…' : '✓ 确认执行'}
          </button>
          <button className="secondary" disabled={locked} onClick={onBack}>
            ← 返回调整
          </button>
        </div>
      </footer>
      <dialog
        ref={dialog}
        className="jx-clean-correction"
        aria-labelledby="clean-correction-title"
        onCancel={(event) => { if (locked) event.preventDefault() }}
        onClose={() => setEditing(undefined)}
      >
        {editing && (
          <CorrectionForm
            titleId="clean-correction-title"
            original={editing.issue.original}
            value={editing.value}
            error={editing.error}
            locked={locked}
            onChange={(value) => setEditing({ ...editing, value, error: '' })}
            onCancel={() => dialog.current?.close()}
            onSubmit={() => {
              try {
                onCorrect(editing.issue, editing.value)
                dialog.current?.close()
              } catch (cause) {
                setEditing({
                  ...editing,
                  error: cause instanceof Error ? cause.message : '无法应用，请重新核对。',
                })
              }
            }}
          />
        )}
      </dialog>
      <dialog
        ref={batchDialog}
        className="jx-clean-correction"
        aria-labelledby="clean-batch-review-title"
        onCancel={(event) => { if (locked) event.preventDefault() }}
        onClose={() => setBatchSelection(undefined)}
      >
        {batchSelection && (
          <>
            <h3 id="clean-batch-review-title">批量确认保留原值</h3>
            <p className="jx-clean-review-summary">
              {columnLabel(batchSelection[0].column)}列 · 当前 {batchSelection.length.toLocaleString()} 处待核对
              {batchSourceRows && <small>来源行 {batchSourceRows.join('、')}</small>}
            </p>
            <p className="jx-clean-tip">确认后，这批异常移入「已核对」，原值保留。后续检出的异常仍会提示。</p>
            <div className="button-row">
              <button type="button" className="secondary" disabled={locked} onClick={() => batchDialog.current?.close()}>
                取消
              </button>
              <button type="button" disabled={locked} onClick={() => void confirmBatch()}>
                确认 {batchSelection.length.toLocaleString()} 处
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  )
}
