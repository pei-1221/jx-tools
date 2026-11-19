import type { Cell } from './spreadsheet.ts'
import { validDate } from './dates.ts'
/** Inspection only: this never coerces values, fills blanks or changes the source. */
/** 扫描清洗源数据并记录需要复核的内容。 */
export function inspectCleaningRows(rows: Cell[][]) {
  const seen = new Set<string>()
  const duplicates: number[] = [],
    spaces: { row: number; column: number }[] = [],
    dates: { row: number; column: number; value: string }[] = []
  let blanks = 0
  rows.slice(1).forEach(/* 逐行带原始位置核对清洗结果，表头不参与数据检查。 */ (row, index) => {
    const rowNumber = index + 1,
      key = JSON.stringify(row)
    if (seen.has(key)) duplicates.push(rowNumber)
    seen.add(key)
    row.forEach(/* 检查该行每个字段并将发现定位到具体列。 */ (cell, column) => {
      if (cell === null || cell === '') blanks++
      if (typeof cell !== 'string') return
      if (cell !== cell.replace(/^ +| +$/g, '')) spaces.push({ row: rowNumber, column })
      const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(cell.trim())
      if (m && !validDate(`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`))
        dates.push({ row: rowNumber, column, value: cell })
    })
  })
  return { duplicates, spaces, dates, blanks }
}
