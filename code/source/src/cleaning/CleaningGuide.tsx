import type { RefObject } from 'react'
import type { Cell } from '../domain/spreadsheet'
import { DataPreview } from '../DataPreview'
import { operationLabel } from './catalog'
import type { CleaningOperation } from './types'
import type { CleaningInspection } from './inspection'

/** 解释清洗工作台当前操作及下一步。 */
export function CleaningGuide({
  inspection,
  formatDate,
  selected,
  required,
  hasResult,
  locked,
  canPreview,
  previewButton,
  onSelect,
  onRequired,
  onPreview,
  reviewedCount,
  onReview,
  canRescan,
  onRescan,
  onTools,
}: {
  inspection: CleaningInspection
  formatDate: (row: number, column: number, cell: Cell) => string | undefined
  selected: CleaningOperation[]
  required: number[]
  hasResult: boolean
  locked: boolean
  canPreview: boolean
  previewButton: RefObject<HTMLButtonElement | null>
  onSelect: (operation: CleaningOperation) => void
  onRequired: (column: number) => void
  onPreview: () => void
  reviewedCount: number
  onReview: () => void
  canRescan: boolean
  onRescan: () => void
  onTools: () => void
}) {
  const { rows, findings, flags, duplicateRows } = inspection
  const columns = rows[0] ?? []
  const visible = [[...columns, '检查提示'], ...rows.slice(1)]
  const suggestions = findings.filter(/* 保留满足“changes大于0”的记录。 */ ({ changes }) => changes > 0)
  const [trim, duplicate, ...checks] = findings
  const chosen = [duplicate, trim, ...checks].filter(/* 保留满足“选中项包含步骤的操作标识”的记录。 */ ({ step }) =>
    selected.includes(step.operation)
  )
  return (
    <>
      <section className="card jx-guide-inspection" aria-labelledby="clean-inspection-title">
        <header className="jx-clean-heading">
          <div>
            <h3 id="clean-inspection-title">清洗建议</h3>
            <p className="jx-clean-tip">
              根据当前数据生成 · 勾选建议后先预览
            </p>
          </div>
          <div className="button-row">
            <button className="secondary" disabled={locked || !canRescan} onClick={onRescan}>
              重新检查
            </button>
            {reviewedCount > 0 && (
              <button className="secondary" disabled={locked || !canRescan} onClick={onReview}>
                查看核对记录
              </button>
            )}
          </div>
        </header>
        {suggestions.length > 0 ? (
          <div className="jx-guide-findings">
            {suggestions.map(/* 为每项建议显示对应的处理规则和预计变化数量。 */ ({ label, step, changes }) => (
              <div key={step.id} className="jx-guide-finding" data-selected={selected.includes(step.operation)}>
                <strong>{label}</strong>
                <span><b>{changes.toLocaleString()}</b> {step.operation === 'deduplicate' ? '行可去重' : '处可整理'}</span>
                <label>
                  <input type="checkbox" checked={selected.includes(step.operation)} disabled={locked}
                    onChange={/* 输入或选择改变时，通知调用方执行 onSelect。 */ () => onSelect(step.operation)} />
                  加入建议
                </label>
              </div>
            ))}
          </div>
        ) : <p className="jx-clean-tip">当前数据暂无推荐清洗项。</p>}
        <details className="jx-guide-required">
          <summary>指定必填列{required.length > 0 && ' · 已选 ' + required.length + ' 列'}</summary>
          <div className="jx-clean-columns">
            {columns.slice(0, findings[0].step.columns.length).map(/* 按当前表头提供必填字段选择。 */ (label, column) => (
              <label key={column}>
                <input
                  type="checkbox"
                  checked={required.includes(column)}
                  disabled={locked}
                  onChange={/* 输入或选择改变时，通知调用方执行 onRequired。 */ () => onRequired(column)}
                />
                {String(label || '第' + (column + 1) + '列')}
              </label>
            ))}
          </div>
        </details>
      </section>
      <div className="jx-clean-layout">
        <section className="card jx-clean-table">
          <div className="jx-clean-heading">
            <div>
              <h3>{hasResult ? '上次执行结果' : '当前数据'}</h3>
              <p className="jx-clean-tip">蓝色标记可整理的内容</p>
            </div>
          </div>
          <DataPreview
            rows={visible}
            renderCell={/* 把建议针对的原始单元格渲染为可核对的预览。 */ (row, column, cell) => {
              const cells = flags.get(row)
              if (column === columns.length) return (
                <span className="jx-guide-tag">
                  {duplicateRows.has(row) ? '重复候选' : cells ? '可整理' : '—'}
                </span>
              )
              const value = formatDate(row, column, cell) ?? String(cell ?? '')
              return <span className={cells?.has(column) ? 'jx-clean-selected-cell' : undefined}>{value}</span>
            }}
          />
        </section>
        <div className="jx-guide-sidebar">
          <aside className="card jx-clean-plan jx-guide-plan">
            <h3>
              已选建议 <small>{chosen.length} 项</small>
            </h3>
            {chosen.length ? (
              <ol>
                {chosen.map(/* 展示用户已经选择的建议及预计变更数。 */ ({ step, changes }) => (
                  <li key={step.id}>
                    <div>
                      <strong>{operationLabel(step.operation)}</strong>
                      <small>
                        {changes} {step.operation === 'deduplicate' ? '行 · 保留首行' : '处'}
                        {step.format ? ' · ' + step.format : ''}
                      </small>
                    </div>
                    <button
                      className="secondary"
                      aria-label={'取消' + operationLabel(step.operation)}
                      disabled={locked}
                      onClick={/* 点击时，通知调用方执行 onSelect。 */ () => onSelect(step.operation)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p>选择需要执行的清洗建议。</p>
            )}
            <button
              ref={previewButton}
              disabled={locked || !canPreview}
              onClick={/* 点击时，通知调用方执行 onPreview。 */ () => onPreview()}
            >
              预览变更
            </button>
            <p className="jx-clean-tip">确认执行后才记入处理步骤</p>
          </aside>
          <aside className="card jx-guide-plan">
            <h3>还有其他需要？</h3>
            <button className="secondary" disabled={locked || !canRescan} onClick={onTools}>
              打开全部工具
            </button>
            <p className="jx-clean-tip">未识别的字段可手动选列。</p>
          </aside>
          <aside className="card jx-guide-plan jx-guide-future">
            <h3>
              匹配与补全 <small>后续规划</small>
            </h3>
            <p className="jx-clean-tip">按编号补全资料 · 两表核对差异</p>
          </aside>
        </div>
      </div>
    </>
  )
}
