import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readAttendanceSource } from '../../src/domain/attendance-workbench/source.ts'
import { defaultWorkspace } from '../../src/domain/attendance-workbench/types.ts'
import { calculateWorkbench } from '../../src/domain/attendance-workbench/calculate.ts'
import { makeAttendanceReports } from '../../src/domain/attendance-workbench/reports.ts'
import type { DataVersion } from '../../src/domain/project.ts'

export function baselineDigests() {
  const rows = JSON.parse(readFileSync(new URL('../fixtures/attendance-blocks.json', import.meta.url), 'utf8')) as DataVersion['rows']
  const data: DataVersion = { id: 'source', label: 'source', sheetName: 'Sheet1', rows,
    sourceRows: rows.slice(1).map((_, i) => i + 2), date1904: false, kind: 'source' }
  const source = readAttendanceSource(data, '2026-10', {
    shape: 'punches', employee: -1, date: -1, stamp: -1, arrival: -1, departure: -1,
  })
  return Object.fromEntries([true, false].flatMap((four) => [false, true].map((notes) => {
    const w = defaultWorkspace(four)
    if (notes) w.supplements = [
      { id: 'baseline-out', employee: source.employees[0].id, date: '2026-10-05', type: '外出',
        start: '14:00', end: '18:00', reason: '固定合成回归', confirmSchedule: true },
      { id: 'baseline-rest', employee: source.employees[1].id, date: '2026-10-04', type: '休息日确认',
        start: '09:00', end: '18:00', reason: '固定合成回归', confirmSchedule: true },
    ]
    const days = calculateWorkbench(source, '2026-10', w)
    const reports = makeAttendanceReports(source, days, '2026-10', w)
    return [(four ? 'four' : 'two') + (notes ? '-notes' : '-original'),
      createHash('sha256').update(JSON.stringify({ days, reports })).digest('hex')]
  })))
}
