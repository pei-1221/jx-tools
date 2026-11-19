import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readAttendanceSource } from '../../src/domain/attendance-workbench/source.ts'
import { defaultWorkspace } from '../../src/domain/attendance-workbench/types.ts'
import { calculateWorkbench } from '../../src/domain/attendance-workbench/calculate.ts'
import { makeAttendanceReports } from '../../src/domain/attendance-workbench/reports.ts'
import type { DataVersion } from '../../src/domain/project.ts'

/** 将固定样例按打卡模式与补录组合重算，生成各组回归摘要。 */
export function baselineDigests(scope: 'all' | 'unchanged' = 'all') {
  const rows = JSON.parse(readFileSync(new URL('../fixtures/attendance-blocks.json', import.meta.url), 'utf8')) as DataVersion['rows']
  const data: DataVersion = { id: 'source', label: 'source', sheetName: 'Sheet1', rows,
    sourceRows: rows.slice(1).map(/* 将数据数组索引换算成含表头的工作表行号。 */ (_, i) => i + 2), date1904: false, kind: 'source' }
  const source = readAttendanceSource(data, '2026-10', {
    shape: 'punches', employee: -1, date: -1, stamp: -1, arrival: -1, departure: -1,
  })
  return Object.fromEntries([true, false].flatMap(/* 为两卡和四卡模式分别构造有无补录的基线结果。 */ (four) => [false, true].map(/* 为两卡和四卡模式分别构造有无补录的基线结果。 */ (notes) => {
    const w = defaultWorkspace(four)
    if (notes) w.supplements = [
      { id: 'baseline-out', employee: source.employees[0].id, date: '2026-10-05', type: '外出',
        start: '14:00', end: '18:00', reason: '固定合成回归', confirmSchedule: true },
      { id: 'baseline-rest', employee: source.employees[1].id, date: '2026-10-04', type: '休息日确认',
        start: '09:00', end: '18:00', reason: '固定合成回归', confirmSchedule: true },
    ]
    const days = calculateWorkbench(source, '2026-10', w)
    // The approved repair changes only unused-card explanation text. Restore the
    // historical wording for this frozen digest; all selections, hours, statuses,
    // source punches and report values must still match the original fixture.
    if (scope === 'unchanged') for (const day of days) {
      for (const unused of day.unused) {
        const p = unused.punch
        unused.reason = day.selected.some(/* 找到与目标原卡时刻相同的已选节点。 */ q => q?.seconds === p.seconds)
          ? '相同时间重复打卡，保留原记录'
          : w.rules.mode === 'four' && day.selected[1] &&
              p.seconds > day.selected[1].seconds &&
              p.seconds < day.selected[1].seconds + w.rules.gapMinutes * 60
            ? '不足中午最小间隔'
            : '未被当前取卡规则采用，保留原记录'
      }
    }
    const reports = makeAttendanceReports(source, days, '2026-10', w)
    const projection = scope === 'all' ? { days, reports } : {
      days, detailRows: reports.detailRows, monthlyRows: reports.monthlyRows, draft: reports.draft,
      summaryRows: reports.summaryRows.map(/* 生成对照摘要时排除本次明确调整的应出勤天数字段。 */ (row) => row.map(/* 生成对照摘要时排除本次明确调整的应出勤天数字段。 */ (cell, i) =>
        i === reports.summaryRows[0].indexOf('应出勤天数') ? null : cell)),
      dayRows: reports.dayRows.map(/* 保留其他日级指标，仅排除已知变化的比较列。 */ (row) => row.map(/* 保留其他日级指标，仅排除已知变化的比较列。 */ (cell, i) => i === 3 ? null : cell)),
    }
    return [(four ? 'four' : 'two') + (notes ? '-notes' : '-original'),
      createHash('sha256').update(JSON.stringify(projection)).digest('hex')]
  })))
}
