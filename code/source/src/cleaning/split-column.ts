import type { Cell } from '../domain/spreadsheet.ts'
import { checkTableShape, limits } from '../domain/resource-limits.ts'
import type { Grid, Query } from './table-query.ts'

export const delimiters = {slash:'/',comma:',',chineseComma:'，',semicolon:';',space:' ',tab:'\t',custom:''} as const

/** 按单元格内的字面分隔符拆分；连续分隔符与首尾空段都保留位置。 */
export function splitColumn(grid: Grid, q: Query, column: number): Grid {
  if (!Object.hasOwn(delimiters, q.mode)) throw new Error('请选择分隔符。')
  const separator = q.mode === 'custom' ? q.value : delimiters[q.mode as keyof typeof delimiters]
  if (!separator || separator.length > limits.textLength) throw new Error('请输入有效的分隔符。')
  const { rows, headers } = grid
  const keep = q.keepOriginal !== false
  const start = column + Number(keep)
  let width = 1
  // 先检查整个工作表的最大段数和容量，再分配结果表。
  for (let r = 1; r < rows.length; r++) {
    const value = rows[r][column]
    if (typeof value !== 'string') continue
    const count = value.split(separator, limits.columns + 1).length
    if (count > width) {
      width = count
      checkTableShape(rows.length, headers.length - Number(!keep) + width, '拆分结果')
    }
  }
  if (width < 2) throw new Error('这一列没有找到所选分隔符，请重新选择。')
  if (q.outputNames && q.outputNames.length !== width) throw new Error('拆分列数已变化，请重新设置列名。')
  const occupied = new Set(headers.filter(/* 收集拆分后仍存在的字段。 */ (_, i) => keep || i !== column).map(/* 对实际字段名去空格后检查冲突。 */ h => h.trim()))
  const titles = Array.from({length:width}, /* 逐项生成并校验拆分列名。 */ (_, i) => {
    let name = q.outputNames?.[i]?.trim()
    if (q.outputNames) {
      if (!name || name.length > limits.textLength || occupied.has(name)) throw new Error('结果列名不能为空、过长或重名。')
    } else {
      const base = headers[column].slice(0, limits.textLength - 16) + '.' + (i + 1)
      name = base
      let suffix = 2
      while (occupied.has(name)) name = base + ' (' + suffix++ + ')'
    }
    occupied.add(name)
    return name
  })
  /** 在原列或其右侧插入一组字段。 */
  function insert<T>(values: T[], fields: T[]) {
    return [...values.slice(0,start), ...fields, ...values.slice(column + 1)]
  }
  const output = rows.map(/* 分别生成拆分后的表头及数据行。 */ (row, r) => {
    if (!r) return insert<Cell>(row, titles)
    const value = row[column] ?? null
    const pieces = typeof value === 'string' ? value.split(separator) : [value]
    const parts = Array.from({length:width}, /* 缺失或空片段保持空值。 */ (_,i) => pieces[i] === '' ? null : pieces[i] ?? null)
    // 短行可能没有源列；先补足左侧，确保新列仍与表头对齐。
    const left = Array.from({length:start}, /* 补齐本行原有字段的位置。 */ (_,i) => row[i] ?? null)
    return [...left, ...parts, ...row.slice(column + 1)]
  })
  const origins = grid.sourceColumns ?? headers.map(/* 按原顺序记录默认来源列号。 */ (_,i) => i)
  return {...grid, headers:insert(headers,titles), rows:output, sourceColumns:insert(origins,Array<number>(width).fill(-1))}
}
