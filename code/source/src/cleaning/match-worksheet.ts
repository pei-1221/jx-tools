import type { Cell, ExportDates } from '../domain/spreadsheet.ts'
import { checkTableShape, limits } from '../domain/resource-limits.ts'
import type { Grid, Query } from './table-query.ts'
import type { Review } from './query-review.ts'
import { convertDateSystem } from './append-worksheet.ts'

/** 第一组沿用旧项目的字段名，新增条件按页面从上到下的次序参与匹配。 */
export function matchPairs(query:Query): [string,string][] {
  return [[query.columns[0] ?? '', query.value], ...(query.additionalMatchPairs ?? [])]
}

/** 按勾选次序读取来源字段与结果列名，兼容已保存的单字段步骤。 */
export function matchOutputs(query:Query): [string,string][] {
  return query.matchOutputs ?? (query.extra ? [[query.extra,query.target]] : [])
}

/** 给新勾选的字段取一个尚未使用的结果列名。 */
export function nextMatchTitle(field:string, used:string[]):string {
  const base=field.trim() || '匹配结果'
  const names=new Set(used.map(name=>name.trim()))
  if (!names.has(base)) return base
  let suffix='（匹配）', index=1
  while (names.has(base+suffix)) suffix='（匹配 '+(++index)+'）'
  return base+suffix
}

/** 按所有条件精确匹配，保留数字与文本的区别；任一条件为空均视为未匹配。 */
function keyOf(row:Cell[], columns:number[]): string | undefined {
  const values = columns.map(column => row[column])
  if (values.some(value => value == null || value === '')) return undefined
  return JSON.stringify(values)
}

/** 用对照表的唯一组合键带回所选字段；重复键提示原表行，主表的行顺序及金额保持原样。 */
export function matchWorksheet(grid:Grid, other:Grid, query:Query, from1904:boolean, to1904:boolean, review?:Review):Grid {
  const pairs = matchPairs(query)
  const left = pairs.map(([name]) => grid.headers.indexOf(name))
  const right = pairs.map(([,name]) => other.headers.indexOf(name))
  if (left.includes(-1) || right.includes(-1)) throw new Error('请为每组条件选择本表匹配列和对方匹配列。')
  if (new Set(pairs.map(pair => JSON.stringify(pair))).size !== pairs.length) throw new Error('同一组匹配条件已添加。')
  const outputs = matchOutputs(query)
  const fields = outputs.map(([field]) => other.headers.indexOf(field))
  if (!fields.length || fields.includes(-1)) throw new Error('请选择要带入的字段。')
  if (new Set(fields).size !== fields.length) throw new Error('同一个带入字段只能选择一次。')
  const titles = outputs.map(([,title]) => title.trim())
  const used = new Set(grid.headers.map(name=>name.trim()))
  for (const title of titles) {
    if (!title || used.has(title) || title.length > limits.textLength) throw new Error('请填写未使用的新列名。')
    used.add(title)
  }
  const width = grid.headers.length
  checkTableShape(grid.rows.length, width + fields.length, '匹配结果')
  const outputIndex = new Map(fields.map((col,i) => [col,i]))
  const formats = new Map<number,ExportDates['cells']>()
  const adjusted = new Map<number,Cell[]>()
  for (const cell of other.dateCells ?? []) {
    const [row,col,pattern] = cell
    const position = outputIndex.get(col)
    if (position !== undefined) {
      const rowFormats = formats.get(row) ?? []
      rowFormats.push([row,width+position,pattern,cell[3]])
      formats.set(row,rowFormats)
    }
    if (from1904 === to1904 || (position === undefined && !right.includes(col))) continue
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
    if (i === 0) return [...row,...titles]
    const key = keyOf(row,left)
    const hit = key === undefined ? undefined : index.get(key)
    const expanded = Array.from({length:width}, (_,c) => row[c] ?? null)
    if (hit === undefined) return [...expanded,...fields.map(() => null)]
    matched++
    for (const [,col,format,text] of formats.get(hit) ?? []) dates.push([i,col,format,text])
    const record = adjusted.get(hit) ?? other.rows[hit]
    return [...expanded,...fields.map(col => record[col] ?? null)]
  })
  if (review) review.matched = matched
  return {...grid, rows, headers:[...grid.headers,...titles],
    sourceColumns:[...(grid.sourceColumns ?? grid.headers.map((_,i) => i)),...fields.map(() => -1)],
    ...(dates.length && {dateCells:dates})}
}
