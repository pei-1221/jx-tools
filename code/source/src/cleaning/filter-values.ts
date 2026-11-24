import type { Grid } from './table-query.ts'

/** 同一步的选项计数与筛选共用显示值。纯空白归入空白项，其他文本保留原样。 */
export function columnFilterValues(grid:Grid, column:number):string[] {
  const formatted = new Map<number,string>()
  for (const [r,c,,text] of grid.dateCells ?? []) if (c === column) formatted.set(r,text)
  return grid.rows.slice(1).map(/* 提取可用于筛选的显示值。 */ (row,i) => {
    const raw = row[column]
    if (raw == null || (typeof raw === 'string' && !raw.trim())) return ''
    return formatted.get(i+1) ?? String(raw)
  })
}

/** 按当前步骤的输入全表统计，选项按首次出现顺序排列。 */
export function filterCounts(values:string[]) {
  const counts = new Map<string,number>()
  for (const value of values) counts.set(value,(counts.get(value) ?? 0)+1)
  return [...counts.entries()]
}
