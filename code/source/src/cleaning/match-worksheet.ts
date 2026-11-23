import type { Cell, ExportDates } from '../domain/spreadsheet.ts'
import { checkTableShape } from '../domain/resource-limits.ts'
import type { Grid, Query } from './table-query.ts'
import type { Review } from './query-review.ts'
import { convertDateSystem } from './append-worksheet.ts'

/** 第一组沿用旧项目的字段名，新增条件按页面从上到下的次序参与匹配。 */
export function matchPairs(query:Query): [string,string][] {
  return [[query.columns[0] ?? '', query.value], ...(query.additionalMatchPairs ?? [])]
}

/** 按所有条件精确匹配，保留数字与文本的区别；任一条件为空均视为未匹配。 */
function keyOf(row:Cell[], columns:number[]): string | undefined {
  const values = columns.map(column => row[column])
  if (values.some(value => value == null || value === '')) return undefined
  return JSON.stringify(values)
}

/** 用对照表的唯一组合键带回一列；重复键提示原表行，主表的行顺序及金额保持原样。 */
export function matchWorksheet(grid:Grid, other:Grid, query:Query, from1904:boolean, to1904:boolean, review?:Review):Grid {
  const pairs = matchPairs(query)
  const left = pairs.map(([name]) => grid.headers.indexOf(name))
  const right = pairs.map(([,name]) => other.headers.indexOf(name))
  if (left.includes(-1) || right.includes(-1)) throw new Error('请为每组条件选择本表匹配列和对方匹配列。')
  if (new Set(pairs.map(pair => JSON.stringify(pair))).size !== pairs.length) throw new Error('同一组匹配条件已添加。')
  const field = other.headers.indexOf(query.extra)
  if (field < 0) throw new Error('请选择要带入的字段。')
  const title = query.target.trim()
  if (!title || grid.headers.includes(title)) throw new Error('请填写未使用的新列名。')
  const width = grid.headers.length
  checkTableShape(grid.rows.length, width + 1, '匹配结果')
  const formats = new Map<number,ExportDates['cells'][number]>()
  const adjusted = new Map<number,Cell[]>()
  for (const cell of other.dateCells ?? []) {
    const [row,col,pattern] = cell
    if (col === field) formats.set(row,cell)
    if (from1904 === to1904 || (col !== field && !right.includes(col))) continue
    const value = other.rows[row][col]
    if (typeof value !== 'number') continue
    const values = adjusted.get(row) ?? [...other.rows[row]]
    values[col] = convertDateSystem(value,pattern,from1904,to1904)
    adjusted.set(row,values)
  }
  const index = new Map<string,number>()
  for (let row = 1; row < other.rows.length; row++) {
    const key = keyOf(adjusted.get(row) ?? other.rows[row], right)
    if (key === undefined) continue
    const prior = index.get(key)
    if (prior !== undefined) throw new Error('对方工作表的匹配值重复（'+key+'），请核对第 '+other.sourceRows[prior-1]+'、'+other.sourceRows[row-1]+' 行，或添加匹配条件。')
    index.set(key,row)
  }
  const dates = [...(grid.dateCells ?? [])]
  let matched = 0
  const rows = grid.rows.map((row,i) => {
    if (i === 0) return [...row,title]
    const key = keyOf(row,left)
    const hit = key === undefined ? undefined : index.get(key)
    const expanded = Array.from({length:width}, (_,c) => row[c] ?? null)
    if (hit === undefined) return [...expanded,null]
    matched++
    const cell = formats.get(hit)
    if (cell) dates.push([i,width,cell[2],cell[3]])
    return [...expanded,(adjusted.get(hit) ?? other.rows[hit])[field] ?? null]
  })
  if (review) review.matched = matched
  return {...grid, rows, headers:[...grid.headers,title],
    sourceColumns:[...(grid.sourceColumns ?? grid.headers.map((_,i) => i)),-1],
    ...(dates.length && {dateCells:dates})}
}
