import type { Cell } from '../domain/spreadsheet.ts'
import type { Grid } from './table-query.ts'
import { normalizeCleaningDate } from './date-conversion.ts'
import { offsetDate } from './date-offset.ts'

export type CalendarGroup = { column:string; unit:'day'|'month' }

/** 从工作簿的格式判断是否含日历部分；排除时分秒和时长。 */
function hasCalendarFormat(format:string) {
  return /[yd]/i.test(format.replace(/"[^"]*"|\\.|\[[^\]]*\]/g,''))
}

/** 仅对有日期依据的分组字段提供粒度，普通编号、金额和纯时间列沿用原值。 */
export function calendarColumns(grid:Grid, selected:string[]) {
  if (!selected.length) return []
  const formatted = new Set<number>()
  for (const [,column,format] of grid.dateCells ?? []) if (hasCalendarFormat(format)) formatted.add(column)
  return selected.filter(/* 挑选包含日期数据的分组维度。 */ name=>{
    const c = grid.headers.indexOf(name)
    if (formatted.has(c) || /日期|年月日|(?:^|[_ -])date(?:$|[_ -])|datetime|timestamp/i.test(name)) return true
    return grid.rows.some(/* 结合字段名和实际内容识别日期。 */ (row,r)=>{
      if (!r) return false
      const value=row[c]
      if (/时间|date|time/i.test(name) && /^\d{8}$/.test(String(value))) return true
      return typeof value==='string' && /^[0-9０-９]{4}[-/.年／．－][0-9０-９]{1,2}[-/.月／．－]/.test(value.trim())
    })
  })
}

/** 按工作簿日历取日期，不让小数秒或浏览器时区把午夜移到另一日。 */
export function calendarKey(value:Cell, unit:CalendarGroup['unit'], date1904:boolean, format?:string) {
  if (value == null || String(value).trim()==='') return null
  let input=value
  if (typeof value==='number') {
    if (format && hasCalendarFormat(format)) input=Math.floor(value)
    else if (format || !/^\d{8}$/.test(String(value))) throw new Error('请核实日期，输入年、月、日')
  }
  const text=String(normalizeCleaningDate(input,{id:'group',operation:'date',columns:[],dateTime:'preserve'},date1904)).slice(0,10)
  const day=unit==='month' ? text.slice(0,7)+'-01' : text
  return {serial:offsetDate(day,0,date1904).serial, text:unit==='month'?day.slice(0,7):day, format:unit==='month'?'yyyy-mm':'yyyy-mm-dd'}
}
