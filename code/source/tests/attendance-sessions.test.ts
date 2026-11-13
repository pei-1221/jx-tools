import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  Supplement,
} from '../src/domain/attendance-workbench/types.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import {
  sessionSymbol,
  sessionStatusText,
} from '../src/domain/attendance-workbench/sessions.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { compactDailyHours } from '../src/attendance/presentation.ts'
const date = '2026-10-12'
function run(times: string[], configure?: (w: AttendanceWorkspace) => void) {
  const source: AttendanceSource = {
    layout: 'blocks',
    employees: [{ id: 'A', name: 'A', department: '' }],
    issues: [],
    occupiedCells: 1,
    punches: times.map((time, i) => ({
      id: String(i),
      employee: 'A',
      date,
      seconds: seconds(time),
      cell: 'A' + i,
      raw: time,
    })),
  }
  const workspace = defaultWorkspace(true)
  configure?.(workspace)
  const days = calculateWorkbench(source, '2026-10', workspace)
  const day = days.find((d) => d.date === date)!
  return {
    source,
    workspace,
    days,
    day,
    reports: makeAttendanceReports(source, days, '2026-10', workspace),
  }
}
const note = (
  type: Supplement['type'],
  start: string,
  end: string,
  id = 'n'
): Supplement => ({ id, employee: 'A', date, type, start, end, reason: '核实' })
void test('four nodes remain attached to their own sessions; repeated presses cannot cross-pair into evening', () => {
  const { day } = run([
    '09:00',
    '09:01',
    '12:00',
    '12:03',
    '12:10',
    '12:12',
    '18:00',
    '18:02',
  ])
  assert.deepEqual(
    day.sessions.map((s) => s.selected.map((p) => p?.seconds)),
    [
      [seconds('09:00'), seconds('12:00')],
      [seconds('12:10'), seconds('18:02')],
    ]
  )
  assert.deepEqual(
    day.sessions.map((s) => s.workedSeconds),
    [10800, 14400]
  )
  assert.equal(day.punches.length, 8)
  const missing = run(['09:00', '12:00', '12:03', '18:00']).day
  assert.equal(missing.sessions[0].pending, false)
  assert.equal(missing.sessions[1].pending, true)
  assert.equal(missing.workedSeconds, 10800)
})
void test('morning leave and afternoon attendance, and partial leave, do not become full-day labels', () => {
  const { day, workspace, reports } = run(['14:00', '18:00'], (w) => {
    w.supplements = [note('年假', '09:00', '12:00')]
  })
  assert.deepEqual(day.sessions[0].statuses, ['年假'])
  assert.deepEqual(day.sessions[1].statuses, ['正常'])
  assert.equal(day.sessions[0].leaveSeconds, 10800)
  assert.equal(day.sessions[1].workedSeconds, 14400)
  assert.equal(reports.monthlyRows[1][3], '上午')
  assert.equal(reports.monthlyRows[2][3], '下午')
  const col = reports.monthlyRows[0].indexOf(date)
  assert.equal(reports.monthlyRows[1][col], '年')
  assert.equal(reports.monthlyRows[2][col], '✓')
  const partial = run(['10:00', '12:00', '14:00', '18:00'], (w) => {
    w.supplements = [note('事假', '09:00', '10:00')]
  }).day
  assert.equal(sessionSymbol(partial.sessions[0], workspace.symbols), '事*')
  assert.match(sessionStatusText(partial.sessions[0]), /部分时段/)
  assert.equal(partial.sessions[0].workedSeconds, 7200)
})
void test('per-session seconds sum exactly to original daily totals including mixed leave and business', () => {
  const { days } = run(['09:08:23', '12:00', '14:00', '17:46:21'], (w) => {
    w.supplements = [
      note('外出', '10:00', '11:00'),
      note('年假', '15:00', '16:00', 'leave'),
    ]
  })
  for (const day of days)
    for (const key of [
      'expectedSeconds',
      'workedSeconds',
      'businessSeconds',
      'leaveSeconds',
      'recognizedSeconds',
      'lateSeconds',
      'earlySeconds',
    ] as const)
      assert.equal(
        day.sessions.reduce((s, p) => s + p[key], 0),
        day[key],
        day.date + ' ' + key
      )
})
void test('both missing sessions count as one pending day and use pending rather than zero in compact view', () => {
  const { day, reports, days } = run([])
  assert.ok(day.sessions.every((s) => s.pending))
  assert.equal(reports.summaryRows[1][10], 22)
  const rows = compactDailyHours(reports.detailRows, days),
    row = rows.find((r) => r[0] === date)!
  assert.equal(row[2], '待核对')
  assert.equal(row[4], '待核对')
  assert.equal(row[7], '0 *')
})
void test('rest and manual rest confirmation retain session review; no automatic work or overtime', () => {
  const { day } = run(['09:00', '12:00', '14:00', '18:00'], (w) => {
    w.rules.restDates = [date]
  })
  assert.ok(day.sessions.every((s) => s.pending && s.statuses.includes('休息')))
  assert.equal(day.workedSeconds, 0)
  const reviewed = run(['09:00', '12:00'], (w) => {
    w.rules.restDates = [date]
    w.supplements = [note('休息日确认', '00:00', '23:59:59')]
  }).day
  assert.ok(reviewed.sessions.every((s) => !s.pending))
  assert.equal(reviewed.recognizedSeconds, 0)
})
void test('two-punch rules remain a single whole-day session and export one row per employee', () => {
  const { day, reports, days } = run(['09:00', '18:00'], (w) => {
    w.rules.mode = 'two'
  })
  assert.equal(day.sessions.length, 1)
  assert.equal(day.sessions[0].label, '全天')
  assert.equal(day.workedSeconds, 9 * 3600)
  assert.equal(reports.monthlyRows.length, 2)
  assert.equal(reports.monthlyRows[1][3], '全天')
  assert.equal(compactDailyHours(reports.detailRows, days)[0].length, 6)
})

void test('XLSX monthly sheet has paired rows, frozen-identity merges and literal session values', async () => {
  const { read, utils } = await import('xlsx')
  const { exportTables } = await import('../src/domain/spreadsheet.ts')
  const { reports } = run(['14:00', '18:00'], (w) => {
    w.supplements = [note('年假', '09:00', '12:00')]
  })
  const book = read(exportTables(reports.reportSheets), { type: 'array' })
  const rows = utils.sheet_to_json<(string | number)[]>(
    book.Sheets['考勤明细'],
    { header: 1 }
  )
  const header = rows.findIndex((r) => r[0] === '工号' && r[3] === '时段')
  assert.equal(rows.length - header - 1, 2)
  assert.equal(rows[header + 1][3], '上午')
  assert.equal(rows[header + 2][3], '下午')
  const col = rows[header].findIndex((v) => String(v).startsWith(date.slice(-2) + '\n'))
  assert.equal(rows[header + 1][col], '年')
  assert.equal(rows[header + 2][col], '✓')
  assert.deepEqual(
    book.Sheets['考勤明细']['!merges']!.filter((m) => m.s.r > 0),
    [0, 1, 2].map((c) => ({ s: { r: header + 1, c }, e: { r: header + 2, c } }))
  )
  const detailHeader = reports.detailRows[0]
  assert.ok(detailHeader.includes('上午状态'))
  assert.ok(detailHeader.includes('下午待核对'))
})
