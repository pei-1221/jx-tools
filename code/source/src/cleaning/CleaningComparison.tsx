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

/** 把单元格数据转成对比展示文字。 */
function cellText(value: Cell | undefined) {
  return value === null || value === undefined || value === '' ? '空白' : String(value)
}

/** 并排呈现清洗前后差异、已核对项和还原操作。 */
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
    ? [...new Set(batchSelection.map(/* 转换 batchSelection 中的每一项，计算 行或'#' + issue.inputRow。 */ (issue) => issue.row || '#' + issue.inputRow))]
    : undefined
  const [editing, setEditing] = useState<
    { issue: CleaningIssue; value: string; error: string } | undefined
  >()
  const [filter, setFilter] = useState<Filter>('全部记录')
  const [page, setPage] = useState(0)
  const editedSteps = useMemo(
    /** 按依赖缓存计算结果，筛选数据。 */
    () => steps.filter(/* 按步骤顺序对照已保存配置，找出本次编辑过的规则。 */ (step, index) => JSON.stringify(step) !== JSON.stringify(savedSteps[index])),
    [steps, savedSteps]
  )
  const removedSteps = savedSteps.filter(/* 单独列出在此次流程中被移除的旧步骤。 */ (step) => !steps.some(/* 核对旧步骤是否仍存在于本次流程。 */ (next) => next.id === step.id))
  const affectedColumns = new Set(editedSteps.flatMap(/* 展开 editedSteps 中的每一项，取出步骤的列。 */ (step) => step.columns))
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
  /** 取得对比表中的列名。 */
  const columnLabel = (field: number) => String(preview.afterHeaders[field] || '第 ' + (field + 1) + ' 列')
  const visibleRows = {
    '全部记录': allRows,
    '只看变更': changedRows,
    '只看异常': selectedIssues && column !== undefined ? issueRows.filter(/* 保留满足“行的问题包含列”的记录。 */ (row) => row.issues?.has(column)) : issueRows,
    '已核对': reviewedRows,
  }[filter]
  const totalPages = Math.max(1, Math.ceil(visibleRows.length / pageSize))
  const currentPage = Math.min(page, totalPages - 1)
  const pageRows = visibleRows.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  const correctionCount = steps.reduce(/* 对照各步骤上次保存的修正，合计新增或变更的人工修正数。 */ (total, step) => {
    const saved = savedSteps.find(/* 查找首个满足“标识等于步骤的标识”的记录。 */ (item) => item.id === step.id)?.corrections ?? []
    return (
      total +
      (step.corrections ?? []).filter(
        /** 仅计算上一次保存后新增或修改的人工修正。 */
        (item) =>
          !saved.some(
            /** 检查是否存在满足“inputRow等于inputRow且列等于列且值等于值”的记录。 */
            (previous) =>
              previous.inputRow === item.inputRow &&
              previous.column === item.column &&
              previous.value === item.value
          )
      ).length
    )
  }, 0)

  useEffect(/* 在预览或筛选条件变化时同步对比表的当前展示状态。 */ () => {
    heading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [])

  const isEditing = !!editing
  useEffect(/* 同步组件与外部状态，打开模态窗口。 */ () => {
    if (isEditing && !dialog.current?.open) dialog.current?.showModal()
  }, [isEditing])

  /** 更新差异列表的筛选条件。 */
  function selectFilter(next: Filter) {
    setFilter(next)
    setColumn(undefined)
    setPage(0)
    resetScroll()
  }

  /** 针对选定差异恢复原值。 */
  async function restore(key: string, batch?: string) {
    try {
      await onRestoreReview(key, batch)
      setReviewError('')
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : '无法恢复待核对状态，请重试。')
    }
  }

  /** 保留当前问题的核对决定。 */
  async function keepIssue(issue: CleaningIssue) {
    try {
      await onReview([issue], null)
      setReviewError('')
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : '无法保存核对状态。')
    }
  }

  /** 确认当前批次的处理结果。 */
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

  /** 切换视图时重置滚动位置。 */
  function resetScroll() {
    if (before.current) before.current.scrollTop = 0
    if (after.current) after.current.scrollTop = 0
  }

  /** 同步两侧对比表的位置。 */
  function syncScroll(event: UIEvent<HTMLDivElement>, isResult: boolean) {
    const other = (isResult ? before : after).current
    const { scrollTop } = event.currentTarget
    if (other && Math.abs(other.scrollTop - scrollTop) >= 1) other.scrollTop = scrollTop
  }

  /** 生成可用的还原操作。 */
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
          onClick={/* 点击时，针对选定差异恢复原值。 */ () => void restore(entry.key)}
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
        onChange={/* 根据用户选中的异常恢复对应核对记录。 */ (event) => {
          const issue = issues[Number(event.currentTarget.value)]
          const entry = issue && reviewed.get(issue)
          if (entry) void restore(entry.key)
        }}
      >
        <option value="">选择要恢复的异常</option>
        {issues.map(/* 转换 问题 中的每一项，生成下拉选项。 */ (issue, index) => (
          <option key={index} value={index}>{columnLabel(issue.column)} · {issue.message}</option>
        ))}
      </select>
    )
  }

  /** 渲染指定一侧的对比表。 */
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
          onScroll={/* 滚动时，同步两侧对比表的位置。 */ (event) => syncScroll(event, isResult)}
        >
          <table style={{ minWidth: 68 + columns.length * 105 + (showReviewActions ? 110 : 0) }}>
            <colgroup>
              <col className="jx-clean-row-number" />
              {columns.map(/* 转换 列 中的每一项，生成col 组件。 */ (_, index) => (
                <col key={index} />
              ))}
              {showReviewActions && <col className="jx-clean-review-action-column" />}
            </colgroup>
            <thead>
              <tr>
                <th scope="col">来源行</th>
                {columns.map(/* 转换 列 中的每一项，生成列标题。 */ (name, index) => (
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
              {pageRows.map(/* 转换 pageRows 中的每一项，生成可用的还原操作。 */ (row) => {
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
                      columns.map(/* 逐列并排显示处理前后内容及该单元格的异常和核对状态。 */ (_, column) => {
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
                            /** 给单元格提示列出触发步骤、检查信息及该步骤的输入原值。 */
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
                                  onClick={/* 点击时，更新editing。 */ () => {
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
                                  onClick={/* 点击时，保留当前问题的核对决定。 */ () => void keepIssue(issue)}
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
      ...editedSteps.map(/* 转换 editedSteps 中的每一项，合并 stepLabel(step) 和 (step.format ? ' → ' + step.format : '')。 */ (step) => stepLabel(step) + (step.format ? ' → ' + step.format : '')),
      ...removedSteps.map(/* 转换 removedSteps 中的每一项，合并 “移除” 和 operationLabel(step.operation)。 */ (step) => '移除' + operationLabel(step.operation)),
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
        {metrics.map(/* 显示原始、变更、异常等当前预览指标。 */ ([label, count]) => (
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
          {filters.map(/* 转换 filters 中的每一项，生成操作按钮。 */ (label, index) => (
            <button
              key={label}
              type="button"
              className="secondary"
              aria-pressed={filter === label}
              onClick={/* 点击时，更新差异列表的筛选条件。 */ () => selectFilter(label)}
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
              onChange={/* 输入或选择改变时，更新列，更新页码为0。 */ (event) => {
                const value = event.currentTarget.value
                setColumn(value === '' ? undefined : Number(value))
                setPage(0)
                resetScroll()
              }}
            >
              <option value="">选择异常列</option>
              {[...columnsWithIssues].sort(/* 比较两项以确定顺序，计算 a 与 b 的差。 */ ([a], [b]) => a - b).map(/* 按字段分组列出待核实的异常项。 */ ([field, issues]) => (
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
            onClick={/* 点击时，更新batchSelection，打开模态窗口。 */ () => {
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
              onChange={/* 输入或选择改变时，更新activeBatch。 */ (event) => setActiveBatch(event.currentTarget.value)}
            >
              {[...batchGroups].map(/* 转换 [...batchGroups] 中的每一项，生成下拉选项。 */ ([batch, group], index) => (
                <option key={batch} value={batch}>
                  {columnLabel(group.column)} · 批次 {index + 1} · {group.count.toLocaleString()} 处
                </option>
              ))}
            </select>
          )}
          <strong>✓ {columnLabel(batchGroup.column)}列本批已核对 {batchGroup.count.toLocaleString()} 处</strong>
          <span>原值已保留</span>
          <button type="button" className="secondary" disabled={locked} onClick={/* 点击时，针对选定差异恢复原值。 */ () => void restore('', selectedBatch)}>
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
              onClick={/* 点击时，更新页码，切换视图时重置滚动位置。 */ () => {
                setPage(currentPage - 1)
                resetScroll()
              }}
            >
              上一页
            </button>
            <button
              className="secondary"
              disabled={currentPage + 1 === totalPages}
              onClick={/* 点击时，更新页码，切换视图时重置滚动位置。 */ () => {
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
        onCancel={/* 写入期间阻止关闭修正窗口。 */ (event) => { if (locked) event.preventDefault() }}
        onClose={/* 窗口关闭后，更新editing。 */ () => setEditing(undefined)}
      >
        {editing && (
          <CorrectionForm
            titleId="clean-correction-title"
            original={editing.issue.original}
            value={editing.value}
            error={editing.error}
            locked={locked}
            onChange={/* 输入或选择改变时，更新editing。 */ (value) => setEditing({ ...editing, value, error: '' })}
            onCancel={/* 取消时，关闭当前资源。 */ () => dialog.current?.close()}
            onSubmit={/* 提交表单时，通知调用方执行 onCorrect，关闭当前资源。 */ () => {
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
        onCancel={/* 批量处理期间阻止关闭确认窗口。 */ (event) => { if (locked) event.preventDefault() }}
        onClose={/* 窗口关闭后，更新batchSelection。 */ () => setBatchSelection(undefined)}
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
              <button type="button" className="secondary" disabled={locked} onClick={/* 点击时，关闭当前资源。 */ () => batchDialog.current?.close()}>
                取消
              </button>
              <button type="button" disabled={locked} onClick={/* 点击时，确认当前批次的处理结果。 */ () => void confirmBatch()}>
                确认 {batchSelection.length.toLocaleString()} 处
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  )
}
