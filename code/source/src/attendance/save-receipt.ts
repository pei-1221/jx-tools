import type { DayResult } from '../domain/attendance-workbench/types.ts'
import { dayDisplayStatus } from './presentation.ts'
import { hours } from '../domain/attendance-workbench/time.ts'
export type DayChange = {
  employee: string
  date: string
  name: string
  lines: string[]
}
/** 比较同一天保存前后的计算结果，生成变更摘要。 */
export function describeDayChange(
  before: DayResult,
  after: DayResult,
  name: string
): DayChange {
  const lines: string[] = []
  if (dayDisplayStatus(before) !== dayDisplayStatus(after))
    lines.push(
      '状态：' + dayDisplayStatus(before) + ' → ' + dayDisplayStatus(after)
    )
  for (const [label, key] of [
    ['打卡记录工时', 'workedSeconds'],
    ['因公外出', 'businessSeconds'],
    ['休假合计', 'leaveSeconds'],
    ['认可工时', 'recognizedSeconds'],
  ] as const) {
    if (before[key] !== after[key])
      lines.push(`${label}：${hours(before[key])}h → ${hours(after[key])}h`)
  }
  if (before.pending !== after.pending)
    lines.push(
      '核对状态：' +
        (before.pending ? '待核对' : '已计算') +
        ' → ' +
        (after.pending ? '待核对' : '已计算')
    )
  return {
    employee: after.employee,
    date: after.date,
    name,
    lines: lines.length ? lines : ['记录已保存；当日状态及工时数值未改变。'],
  }
}
