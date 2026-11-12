import { useState } from 'react'
import type { ReactNode } from 'react'
import type { Cell } from './domain/spreadsheet'

export function DataPreview({
  rows,
  caption = true,
  renderCell,
  onEdit,
  pageSize = 20,
}: {
  rows: Cell[][]
  caption?: boolean
  renderCell?: (row: number, column: number, cell: Cell) => ReactNode
  onEdit?: (row: number, column: number, value: string) => void
  pageSize?: number
}) {
  const [page, setPage] = useState(0)
  const count = Math.max(0, rows.length - 1)
  const lastPage = Math.max(0, Math.ceil(count / pageSize) - 1)
  const currentPage = Math.min(page, lastPage)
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
        <table>
          <thead>
            <tr>
              {rows[0]?.map((cell, column) => (
                <th key={column} scope="col">
                  {String(cell ?? '') || '无标题'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, start + pageSize).map((row, offset) => (
              <tr key={start + offset}>
                {(rows[0] ?? []).map((_, column) => {
                  const cell = row[column] ?? null
                  return (
                    <td key={column}>
                      {onEdit ? (
                        <input
                          aria-label={`第 ${start + offset + 1} 行第 ${column + 1} 列`}
                          value={String(cell ?? '')}
                          onChange={(event) =>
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
        </table>
      </div>
      {lastPage > 0 && (
        <div className="button-row">
          <button
            className="secondary"
            type="button"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            上一页
          </button>
          <button
            className="secondary"
            type="button"
            disabled={currentPage === lastPage}
            onClick={() => setPage(currentPage + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </>
  )
}
