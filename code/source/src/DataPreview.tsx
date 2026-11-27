import { useState } from 'react'
import type { ComponentPropsWithRef, ReactNode } from 'react'
import { ColumnWidthHandle } from './project-ui/ColumnWidthHandle'
import { orderedWidths, type WidthSettings } from './project-ui/table-column-widths'
import type { Cell } from './domain/spreadsheet'

/** 按传入表头和数据行显示表格预览。 */
export function DataPreview({
  rows,
  caption = true,
  renderCell,
  renderHeader,
  onEdit,
  pageSize = 20,
  pagination,
  rowClass,
  cellProps,
  footer,
  columns,
}: {
  columns?: WidthSettings & { keys: string[]; text?: (row: number, column: number) => string }
  footer?: ReactNode
  rows: Cell[][]
  pagination?: {page:number; change:(page:number)=>void}
  cellProps?: (row:number,column:number)=>ComponentPropsWithRef<'td'>|undefined
  rowClass?: (row:number)=>string|undefined
  caption?: boolean
  renderHeader?: (column: number, cell: Cell) => ReactNode
  renderCell?: (row: number, column: number, cell: Cell) => ReactNode
  onEdit?: (row: number, column: number, value: string) => void
  pageSize?: number
}) {
  const [page, setPage] = useState(0)
  const [dragWidths, setDragWidths] = useState<number[]>()
  const stored = columns && orderedWidths(columns.keys, columns.saved)
  const widths = columns && (dragWidths ?? stored)
  const count = Math.max(0, rows.length - 1)
  const lastPage = Math.max(0, Math.ceil(count / pageSize) - 1)
  const currentPage = Math.min(pagination?.page??page, lastPage)
  const changePage=pagination?.change??setPage
  const start = 1 + currentPage * pageSize
  return (
    <>
      {caption && (
        <p className="table-caption">
          共 {count.toLocaleString()} 条数据，当前第 {currentPage + 1} /{' '}
          {lastPage + 1} 页。
        </p>
      )}
      <div className="table-scroll">
        <table className={columns ? 'jx-column-table' : undefined}
          style={widths ? { tableLayout: 'fixed', width: widths.reduce((sum, px) => sum + px, 0) } : undefined}>
          {widths && <colgroup>{widths.map((px, i) => <col key={i} style={{width: px}} />)}</colgroup>}
          <thead>
            <tr>
              {rows[0]?.map(/* 转换 rows[0] 中的每一项，生成列标题。 */ (cell, column) => (
                <th key={column} scope="col">
                  {renderHeader ? renderHeader(column, cell) : String(cell ?? '') || '无标题'}
                  {columns && <ColumnWidthHandle key={columns.keys[column]} index={column}
                    label={String(cell ?? '') || '第 ' + (column + 1) + ' 列'} rows={rows}
                    text={columns.text} width={widths?.[column]} preview={setDragWidths}
                    save={next => columns.save(Object.fromEntries(columns.keys.map((key, i) => [key, next[i]])))} />}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, start + pageSize).map(/* 按页显示数据，保留整张表中的原始位置供定位。 */ (row, offset) => (
              <tr key={start + offset} className={rowClass?.(start+offset)}>
                {(rows[0] ?? []).map(/* 按表头顺序渲染该行单元格，交由已注册的格式化逻辑显示。 */ (_, column) => {
                  const cell = row[column] ?? null
                  return (
                    <td key={column} {...cellProps?.(start+offset,column)}>
                      {onEdit ? (
                        <input
                          aria-label={`第 ${start + offset + 1} 行第 ${column + 1} 列`}
                          value={String(cell ?? '')}
                          onChange={/* 输入或选择改变时，通知调用方执行 onEdit。 */ (event) =>
                            onEdit(start + offset, column, event.target.value)
                          }
                        />
                      ) : renderCell ? (
                        renderCell(start + offset, column, cell)
                      ) : (
                        String(cell ?? '')
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
          {footer && <tfoot>{footer}</tfoot>}
        </table>
      </div>
      {lastPage > 0 && (
        <div className="button-row">
          <button
            className="secondary"
            type="button"
            disabled={currentPage === 0}
            onClick={/* 点击时，更新页码。 */ () => changePage(currentPage - 1)}
          >
            上一页
          </button>
          <button
            className="secondary"
            type="button"
            disabled={currentPage === lastPage}
            onClick={/* 点击时，更新页码。 */ () => changePage(currentPage + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </>
  )
}
