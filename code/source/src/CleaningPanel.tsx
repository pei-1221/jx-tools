import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DataPreview } from './DataPreview'
import { TableExport } from './TableExport'
import { emptyCleaningDraft, manualCorrectionVersion } from './domain/project'
import type { CleaningDraft, CleaningState, DataVersion } from './domain/project'
import type { Cell, TableFormat } from './domain/spreadsheet'

/** 连接清洗配置、预览和项目结果保存。 */
export function CleaningPanel({
  input,
  state,
  result,
  busy,
  onDraft,
  onApply,
  onUndo,
  onReturnToCleaning,
  onExport,
  onReturnToAttendance,
}: {
  input: DataVersion
  state: CleaningState
  result?: DataVersion
  busy: boolean
  onDraft: (change: (draft: CleaningDraft) => CleaningDraft) => void
  onApply: (data: DataVersion, baseline: CleaningState) => Promise<void>
  onUndo: () => void
  onReturnToCleaning: () => void
  onExport: (rows: Cell[][], format: TableFormat) => void
  onReturnToAttendance: () => void
}) {
  const { edits, reason, previewed } = state.draft ?? emptyCleaningDraft
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const [returnOpen, setReturnOpen] = useState(false)
  const returnTrigger = useRef<HTMLButtonElement>(null)
  const returnCancel = useRef<HTMLButtonElement>(null)
  const returnConfirm = useRef<HTMLButtonElement>(null)
  const showReturn = returnOpen && !!result
  useLayoutEffect(/* 返回确认弹窗打开时将背景设为不可操作，同时把焦点移到取消按钮。 */ () => {
    if (!showReturn) return
    const app = document.getElementById('root')
    const trigger = returnTrigger.current
    const wasInert = app?.inert ?? false
    if (app) app.inert = true
    returnCancel.current?.focus({ preventScroll: true })
    return /* 退出当前作用域时，将焦点移到目标控件。 */ () => {
      if (app) app.inert = wasInert
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [showReturn])
  const hasManualPreview = previewed && !!edits.length &&
    state.config.trimColumn === -1 && !state.config.deduplicate
  const preview = useMemo(
    /** 按依赖缓存计算结果，按hasManualPreview选择对应结果。 */
    () => hasManualPreview ? manualCorrectionVersion(input, edits, reason) : undefined,
    [hasManualPreview, input, edits, reason]
  )
  const editRows = useMemo(/* 按依赖缓存计算结果，返回数据行。 */ () => {
    if (!edits.length) return input.rows
    const rows = [...input.rows]
    for (const edit of edits) {
      const row = [...rows[edit.row]]
      row[edit.column] = edit.value
      rows[edit.row] = row
    }
    return rows
  }, [input, edits])
  const displayed = preview?.rows ?? result?.rows ?? editRows
  const heading = result
    ? (busy ? '正在处理结果' : '已保存的结果')
    : (preview ? '预览修改' : '编辑单元格')
  const fieldsDisabled = busy || !!preview || !!result
  const canEdit = editing && !fieldsDisabled
  const changeRows = edits.map(/* 把手工修改展开为原始行号、列名、旧值、新值，便于用户核对。 */ ({ row, column, value }) => [
    input.sourceRows[row - 1] || row + 1,
    String(input.rows[0][column] ?? '') || '第 ' + (column + 1) + ' 列',
    input.rows[row][column] ?? null,
    value,
  ])

  /** 根据当前规则生成待核对的清洗预览。 */
  function makePreview() {
    if (!reason.trim()) {
      setError('请填写人工修正说明。')
      return
    }
    onDraft(/* 响应 onDraft，组装包含previewed的记录。 */ (current) => ({ ...current, previewed: true }))
    setEditing(false)
    setError('')
  }

  /** 确认预览后将清洗结果应用到项目。 */
  async function applyPreview(data: DataVersion) {
    try {
      await onApply(data, state)
      setError('')
    } catch (cause) {
      setReturnOpen(false)
      setError(cause instanceof Error ? cause.message : '无法保存本次修正。')
    }
  }

  return (
    <section className="card result-card cleaning-board" aria-label="人工修正">
      <div className="result-heading">
        <div>
          <p className="eyebrow">表格整理 · 原始数据始终保留</p>
          <h2>{heading}</h2>
        </div>
        <TableExport
          label="导出当前工作表为"
          disabled={busy || !!preview || !!edits.length || !displayed.length}
          onExport={/* 确认导出时，通知调用方执行 onExport。 */ (format) => onExport(displayed, format)}
        />
      </div>
      <ol className="cleaning-steps">
        <li className={!preview && !result ? 'active' : ''}>1 编辑单元格</li>
        <li className={preview ? 'active' : ''}>2 预览修改</li>
        <li className={result ? 'active' : ''}>3 确认保存</li>
      </ol>
      {state.context === 'attendance' && (
        <div className="preview-note">
          <strong>正在修正考勤源数据</strong>
          <p>保存修正后，将结果送回考勤重新校验。缺失打卡请在考勤的补充记录中处理。</p>
        </div>
      )}
      <div className="cleaning-work-grid">
        <aside className="cleaning-rule-panel">
          <div className="manual-correction-fields">
            <h3>人工修正单元格</h3>
            <label className="manual-correction-toggle">
              <input
                type="checkbox"
                checked={editing}
                disabled={fieldsDisabled}
                onChange={/* 输入或选择改变时，更新editing。 */ (event) => setEditing(event.target.checked)}
              />
              编辑数据单元格
            </label>
            <p className="muted">勾选后在表格里改单元格，填写说明后预览。</p>
            <label>
              修改说明（必填）
              <input
                value={result?.operation?.reason ?? reason}
                disabled={fieldsDisabled}
                onChange={/* 输入或选择改变时，通知调用方执行 onDraft。 */ (event) => {
                  const reason = event.target.value
                  onDraft(/* 响应 onDraft，组装包含原因、previewed的记录。 */ (current) => ({ ...current, reason, previewed: false }))
                }}
                placeholder="例如：对照凭证修正金额"
              />
            </label>
          </div>
          <div className={result ? 'button-row manual-saved-actions' : 'button-row'}>
            <button type="button" disabled={busy || !!result || !!preview || !edits.length} onClick={makePreview}>
              预览修改
            </button>
            <button
              type="button"
              disabled={busy || !preview}
              onClick={/* 点击时，确认预览后将清洗结果应用到项目。 */ () => { if (preview) void applyPreview(preview) }}
            >
              确认保存
            </button>
            <button className="secondary" type="button" disabled={busy || !result} onClick={onUndo}>
              撤销结果
            </button>
            <button
              ref={returnTrigger}
              className={result && !busy ? undefined : 'secondary'}
              type="button"
              aria-haspopup="dialog"
              disabled={!result}
              onClick={/* 点击时，更新returnOpen为真。 */ () => setReturnOpen(true)}
            >
              返回清洗
            </button>
          </div>
        </aside>
        <div className="cleaning-result-pane">
          {error && <p role="alert">{error}</p>}
          {previewed && !preview && (
            <p className="preview-note">旧版草稿已保留。请重新预览，核对手动修改后再保存。</p>
          )}
          {!!edits.length && !preview && (
            <p className="preview-note">有 {edits.length} 处修改待确认。</p>
          )}
          {preview && (
            <section className="preview-note" aria-label="本次修改">
              <h3>本次修改 · {edits.length} 个单元格</h3>
              <p>修改说明：{reason}</p>
              <DataPreview caption={false} rows={[[ '来源行', '字段', '修改前', '修改后' ], ...changeRows]} />
              <button
                className="secondary manual-preview-back"
                type="button"
                disabled={busy}
                onClick={/* 点击时，通知调用方执行 onDraft。 */ () => onDraft(/* 响应 onDraft，组装包含previewed的记录。 */ (current) => ({ ...current, previewed: false }))}
              >
                返回调整
              </button>
            </section>
          )}
          {result && (
            <p className="status-note">{busy ? '正在保存或应用修正结果…' : '结果已作为独立版本保存在本地。'}</p>
          )}
          {state.context === 'attendance' && result && (
            <div className="button-row">
              <button disabled={busy} onClick={onReturnToAttendance}>
                将结果送回考勤校验
              </button>
            </div>
          )}
          <DataPreview
            rows={canEdit && input.footerRows ? displayed.slice(0, -input.footerRows) : displayed}
            onEdit={
              canEdit
                ? /* 通知调用方执行 onDraft。 */ (row, column, value) => {
                    onDraft(/* 响应 onDraft，组装包含previewed、edits的记录。 */ (current) => {
                      const other = current.edits.filter(
                        /** 保留满足“行不等于行或列不等于列”的记录。 */
                        (edit) => edit.row !== row || edit.column !== column
                      )
                      return {
                        ...current,
                        previewed: false,
                        edits:
                          String(input.rows[row][column] ?? '') === value
                            ? other
                            : [...other, { row, column, value }],
                      }
                    })
                  }
                : undefined
            }
          />
        </div>
      </div>
      {showReturn && createPortal(
        <div className="manual-return-backdrop">
          <section
            className="jx-clean-correction manual-return-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-return-title"
            aria-describedby="manual-return-message"
            onKeyDown={/* 按键时，更新returnOpen为假，将焦点移到目标控件。 */ (event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                setReturnOpen(false)
              }
              if (event.key === 'Tab') {
                event.preventDefault()
                const next = !busy && event.target === returnCancel.current ? returnConfirm : returnCancel
                next.current?.focus({ preventScroll: true })
              }
            }}
          >
            <h3 id="manual-return-title">返回清洗？</h3>
            <p id="manual-return-message" aria-live="polite">{busy
              ? '正在保存修改，保存完成后即可返回清洗。'
              : '修改已保存。返回后，将使用修改后的数据继续清洗。'}</p>
            <div className="button-row">
              <button ref={returnCancel} className="secondary" type="button" onClick={/* 点击时，更新returnOpen为假。 */ () => setReturnOpen(false)}>
                取消
              </button>
              <button ref={returnConfirm} type="button" disabled={busy} onClick={/* 点击时，更新returnOpen为假，通知调用方执行 onReturnToCleaning。 */ () => {
                setReturnOpen(false)
                onReturnToCleaning()
              }}>
                返回清洗
              </button>
            </div>
          </section>
        </div>,
        document.body,
      )}
    </section>
  )
}
