import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { DataPreview } from '../DataPreview'
import { CorrectionForm } from './CorrectionForm'
import type { Cell } from '../domain/spreadsheet'
import type { AuditIssue } from './audit'
import type { CleaningReviews } from './reviews'

/** 格式化核对表中的单元格。 */
const cellText = (value: Cell) => value === null || value === '' ? '空白' : String(value)
/** 标注问题对应的源数据行。 */
const sourceLine = ({ issue }: AuditIssue) => issue.row || '输入行 ' + (issue.inputRow + 1)

/** 组织检查结果、处理操作与确认状态。 */
export function CleaningReviewStage({
  pending,
  reviewed,
  reviews,
  corrections,
  headers,
  locked,
  loading,
  initialViewReviewed,
  historyActions,
  onKeep,
  onRestore,
  onCorrect,
  onContinue,
}: {
  pending: AuditIssue[]
  reviewed: AuditIssue[]
  reviews: CleaningReviews
  corrections: Cell[][]
  headers: string[]
  locked: boolean
  loading: boolean
  initialViewReviewed: boolean
  historyActions: ReactNode
  onKeep: (items: AuditIssue[], batch: string | null) => Promise<void>
  onRestore: (key: string, batch?: string) => Promise<void>
  onCorrect: (item: AuditIssue, value: string) => Promise<void>
  onContinue: () => void
}) {
  const [viewReviewed, setViewReviewed] = useState(initialViewReviewed)
  const [column, setColumn] = useState('')
  const [dialog, setDialog] = useState<
    { type: 'correct'; item: AuditIssue; value: string } | { type: 'batch'; items: AuditIssue[] }
  >()
  const [error, setError] = useState('')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const dialogOpen = !!dialog
  useEffect(/* 同步组件与外部状态，打开模态窗口。 */ () => {
    if (dialogOpen && !dialogRef.current?.open) dialogRef.current?.showModal()
  }, [dialogOpen])

  const reviewedCount = reviewed.length + corrections.length
  const columns = new Map<number, AuditIssue[]>()
  for (const item of pending) {
    const field = item.issue.column
    const list = columns.get(field) ?? []
    list.push(item)
    columns.set(field, list)
  }
  const batch = column === '' ? undefined : columns.get(Number(column))
  const selectedColumn = batch ? column : ''
  const rows = viewReviewed ? reviewed : batch ?? pending
  const tableKey = viewReviewed ? 'reviewed' : 'pending-' + selectedColumn

  /** 执行当前选定的核对操作。 */
  async function execute(action: () => Promise<void>) {
    setError('')
    try {
      await action()
      dialogRef.current?.close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败，请重试。')
    }
  }

  return (
    <>
      <section className="card jx-clean-review-stage" aria-label="异常核对">
        <header className="jx-clean-heading">
          <div>
            <h3>{viewReviewed ? '核对记录' : '待核对异常'}</h3>
            <p className="jx-clean-tip">逐条核对原值，或按列处理当前这批异常。</p>
          </div>
          <div className="button-row">
            {historyActions}
            <button type="button" className="secondary" aria-pressed={!viewReviewed} onClick={/* 点击时，更新viewReviewed为假。 */ () => setViewReviewed(false)}>
              待核对 {pending.length.toLocaleString()} 处
            </button>
            <button type="button" className="secondary" aria-pressed={viewReviewed} disabled={!reviewedCount}
              onClick={/* 点击时，更新viewReviewed为真。 */ () => setViewReviewed(true)}>
              已核对 {reviewedCount.toLocaleString()} 处
            </button>
          </div>
        </header>
        {!viewReviewed && pending.length > 0 && (
          <div className="jx-clean-review-toolbar">
            <label>
              <strong>按列核对</strong>
              <select aria-label="选择异常列" value={selectedColumn} disabled={locked}
                onChange={/* 输入或选择改变时，更新列。 */ (event) => setColumn(event.currentTarget.value)}>
                <option value="">全部列</option>
                {[...columns].sort(/* 比较两项以确定顺序，计算 a 与 b 的差。 */ ([a], [b]) => a - b).map(/* 按列展示异常组，便于对同一字段集中核对。 */ ([field, items]) => (
                  <option key={field} value={field}>{headers[field]} · {items.length.toLocaleString()} 处</option>
                ))}
              </select>
            </label>
            <button type="button" className="secondary" disabled={locked || !batch}
              onClick={/* 点击时，更新错误信息为“”，更新dialog。 */ () => { if (batch) { setError(''); setDialog({ type: 'batch', items: batch }) } }}>
              批量确认保留原值
            </button>
          </div>
        )}
        {rows.length > 0 && (
          <DataPreview key={tableKey} caption={rows.length > 20 || (!viewReviewed && !!batch)} rows={[
            ['来源行', '字段', '原值', '异常原因', '操作'],
            ...rows.map(/* 把问题定位到真实源行、字段、原值和异常原因。 */ (item) => [sourceLine(item), headers[item.issue.column], cellText(item.issue.original), item.issue.message, '']),
          ]} renderCell={/* 按核对表的列类型显示文本或当前行的操作控件。 */ (row, field, cell) => {
            const item = rows[row - 1]
            if (field === 2 && !viewReviewed) return <strong className="jx-clean-review-original">{cell}</strong>
            if (field !== 4) return String(cell ?? '')
            if (viewReviewed) {
              const batchId = reviews.get(item.key)
              return (
                <div className="button-row">
                  <button type="button" className="secondary" disabled={locked}
                    onClick={/* 点击时，执行当前选定的核对操作。 */ () => void execute(/* 通知调用方执行 onRestore。 */ () => onRestore(item.key))}>恢复待核对</button>
                  {batchId && <button type="button" className="secondary" disabled={locked}
                    onClick={/* 点击时，执行当前选定的核对操作。 */ () => void execute(/* 通知调用方执行 onRestore。 */ () => onRestore(item.key, batchId))}>撤回本批核对</button>}
                </div>
              )
            }
            return (
              <div className="button-row">
                <button type="button" className="secondary" disabled={locked}
                  onClick={/* 点击时，更新错误信息为“”，更新dialog。 */ () => { setError(''); setDialog({ type: 'correct', item, value: String(item.issue.original ?? '') }) }}>
                  修正值
                </button>
                <button type="button" className="secondary" disabled={locked}
                  onClick={/* 点击时，执行当前选定的核对操作。 */ () => void execute(/* 通知调用方执行 onKeep。 */ () => onKeep([item], null))}>确认保留原值</button>
              </div>
            )
          }} />
        )}
        {viewReviewed && corrections.length > 0 && (
          <details open={!reviewed.length}>
            <summary>人工修正记录 · {corrections.length.toLocaleString()} 处</summary>
            <DataPreview rows={[
              ['来源行', '字段', '处理规则', '修改前', '填写值', '原异常原因'],
              ...corrections,
            ]} />
          </details>
        )}
        {!rows.length && (!viewReviewed || !corrections.length) && (
          <p className="jx-clean-tip">{loading ? '正在检查数据…' : viewReviewed ? '暂无核对记录。' : '待核对异常已处理完毕。'}</p>
        )}
        {error && !dialog && <p className="jx-clean-error" role="alert">{error}</p>}
      </section>
      <footer className="card jx-clean-footer jx-clean-compare-footer">
        <span>{pending.length ? '待核对归零后即可继续' : '可以继续查看清洗建议'}</span>
        <button type="button" disabled={locked || pending.length > 0} onClick={onContinue}>进入推荐清洗 →</button>
      </footer>
      <dialog ref={dialogRef} className="jx-clean-correction" aria-labelledby="clean-review-dialog-title"
        onCancel={/* 保存期间阻止关闭核对窗口。 */ (event) => { if (locked) event.preventDefault() }}
        onClose={/* 窗口关闭后，更新dialog，更新错误信息为“”。 */ () => { setDialog(undefined); setError('') }}>
        {dialog?.type === 'correct' && (
          <CorrectionForm
            titleId="clean-review-dialog-title"
            original={dialog.item.issue.original}
            value={dialog.value}
            error={error}
            locked={locked}
            onChange={/* 输入或选择改变时，更新错误信息为“”，更新dialog。 */ (value) => { setError(''); setDialog({ ...dialog, value }) }}
            onCancel={/* 取消时，关闭当前资源。 */ () => dialogRef.current?.close()}
            onSubmit={/* 提交表单时，执行当前选定的核对操作。 */ () => void execute(/* 通知调用方执行 onCorrect。 */ () => onCorrect(dialog.item, dialog.value))}
          />
        )}
        {dialog?.type === 'batch' && (
          <form onSubmit={/* 提交表单时，执行当前选定的核对操作。 */ (event) => {
            event.preventDefault()
            if (!locked) void execute(/* 通知调用方执行 onKeep。 */ () => onKeep(dialog.items, crypto.randomUUID()))
          }}>
            <h3 id="clean-review-dialog-title">批量确认保留原值</h3>
            <p className="jx-clean-tip">
              {headers[dialog.items[0].issue.column]}列当前 {dialog.items.length.toLocaleString()} 处异常将标记为已核对，保留原值。
            </p>
            {error && <p className="jx-clean-error" role="alert">{error}</p>}
            <div className="button-row">
              <button type="button" className="secondary" disabled={locked} onClick={/* 点击时，关闭当前资源。 */ () => dialogRef.current?.close()}>取消</button>
              <button type="submit" disabled={locked}>确认 {dialog.items.length.toLocaleString()} 处</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  )
}
