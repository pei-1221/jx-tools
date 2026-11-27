import test from 'node:test'
import assert from 'node:assert/strict'
import { read, utils } from 'xlsx'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { countDay } from '../src/domain/attendance-workbench/day-counts.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import type { RosterSegment } from '../src/domain/attendance-workbench/roster-segments.ts'
import { monthDates, showTime } from '../src/domain/attendance-workbench/time.ts'
import { defaultWorkspace, type AttendanceSource } from '../src/domain/attendance-workbench/types.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'

const hour = 3600
const start = 9 * hour
const month = '2030-04'
const date = monthDates(month)[0]
const at = (offset: number) => showTime(start + offset * hour)
const segment = (kind: RosterSegment['kind'], from: number, to: number): RosterSegment => ({
  kind, start: at(from), end: at(to), ...(kind === 'work' && { until: at(to + 0.25) }),
})

function segmentedReport(segments: RosterSegment[], offsets: number[]) {
  const w = defaultWorkspace(true)
  w.rules.restDates = monthDates(month).filter(day => day !== date)
  const id = 'DEMO_0'
  w.roster = { name: 'TEST', plan: {
    groups: [{ by: 'all', value: '', rules: w.rules }],
    adjustments: [{ by: 'employee', value: id, when: date, period: 'date', segments }],
  } }
  const source: AttendanceSource = {
    employees: [{ id, name: id, department: 'GROUP_0' }],
    issues: [], layout: 'mapped', occupiedCells: offsets.length,
    punches: offsets.map((offset, i) => ({
      id: String(i), employee: id, date, seconds: start + offset * hour, raw: at(offset), cell: 'A' + (i + 1),
    })),
  }
  const days = calculateWorkbench(source, month, w)
  const day = days.find(result => result.date === date)!
  const report = makeAttendanceReports(source, days, month, w)
  return { id, day, counts: countDay(day, w), report, hours: report.hourMetrics.rows[0] }
}

void test('分段排休、汇总工时和源卡位置与导出的逐日明细一致', () => {
  const { id, report, hours, counts } = segmentedReport([segment('work', 0, 2), segment('rest', 2, 9)], [0, 2])
  assert.deepEqual([hours.expected, hours.worked, hours.rest, hours.unknown], [7, 2, 5, 0])
  assert.deepEqual([counts[0], counts[1], counts[10], counts[11]], [1, 0.5, 0.5, 0])
  const book = read(exportTables(report.reportSheets), { type: 'array' })
  const rows = utils.sheet_to_json<(string | number)[]>(book.Sheets['工时表'], { header: 1 })
  const header = rows.find(row => row.includes('原始打卡及来源'))!
  const detail = rows.find(row => row[0] === id && row[3] === date)!
  assert.deepEqual(['应出勤(h)', '打卡记录工时(h)', '排休工时(h)'].map(label => detail[header.indexOf(label)]), [7, 2, 5])
  const evidence = '分段上班 ' + at(0) + '–' + at(2) + ' 采用卡 ' + at(0) + ' [A1] / ' + at(2) + ' [A2]'
  assert.ok(String(detail[header.indexOf('补充说明')]).includes(evidence))
})

void test('同一半天多段上班只将缺卡段计入未确认工时，天数只待确认一次', () => {
  const { hours, counts, day } = segmentedReport([
    segment('work', 0, 1), segment('rest', 1, 1.5),
    segment('work', 1.5, 2.5), segment('rest', 2.5, 9),
  ], [0, 1, 1.5])
  assert.equal(day.pending, true)
  assert.deepEqual([hours.expected, hours.worked, hours.rest, hours.unknown], [7, 1, 5, 1])
  assert.deepEqual([counts[1], counts[10], counts[11]], [0, 0.5, 1])
})
