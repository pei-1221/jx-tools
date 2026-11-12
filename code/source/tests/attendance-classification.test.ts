import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { utils, write } from 'xlsx'
import { createProject, versionById } from '../src/domain/project.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import {
  defaultWorkspace,
  leaveTypes,
} from '../src/domain/attendance-workbench/types.ts'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  Supplement,
} from '../src/domain/attendance-workbench/types.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import {
  attendancePolicy,
  persistAttendance,
  upgradeAttendancePolicy,
} from '../src/domain/attendance-project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
const date = '2026-10-12'
function source(times: string[] = []): AttendanceSource {
  return {
    layout: 'blocks',
    employees: [
      { id: 'A', name: 'A', department: '' },
      { id: 'B', name: 'B', department: '' },
    ],
    issues: [],
    occupiedCells: times.length,
    punches: times.map((time, i) => ({
      id: String(i),
      employee: 'A',
      date,
      seconds: seconds(time),
      raw: time,
      cell: 'A' + i,
    })),
  }
}
function note(
  type: Supplement['type'],
  start = '09:00',
  end = '18:00',
  id = 'note'
): Supplement {
  return { id, employee: 'A', date, type, start, end, reason: '已核实' }
}
function run(
  notes: Supplement[],
  times: string[] = [],
  configure?: (w: AttendanceWorkspace) => void
) {
  const w = defaultWorkspace(true)
  w.supplements = notes
  configure?.(w)
  const s = source(times),
    days = calculateWorkbench(s, '2026-10', w)
  return {
    w,
    s,
    days,
    day: days.find((d) => d.employee === 'A' && d.date === date)!,
    reports: makeAttendanceReports(s, days, '2026-10', w),
  }
}

void test('full business outing is seven recognized hours with zero punch/leave/absence; lunch excluded', () => {
  const { day, reports } = run([note('外出', '08:00', '22:00')])
  assert.equal(day.expectedSeconds, 7 * 3600)
  assert.equal(day.workedSeconds, 0)
  assert.equal(day.businessSeconds, 7 * 3600)
  assert.equal(day.recognizedSeconds, 7 * 3600)
  assert.equal(day.leaveSeconds, 0)
  assert.equal(day.absenceSeconds, 0)
  assert.equal(day.overtimeSeconds, 0)
  assert.equal(day.pending, false)
  const header = reports.detailRows[0],
    row = reports.detailRows.find((r) => r[0] === 'A' && r[3] === date)!
  assert.equal(row[header.indexOf('因公外出小时')], 7)
  assert.equal(row[header.indexOf('认可工作合计小时')], 7)
  assert.equal(row[header.indexOf('登记旷工小时')], 0)
  assert.equal(row[4], '因公外出')
})

void test('half-day business replaces overlapping punch work, retaining raw punches without double counting', () => {
  const { day } = run(
    [note('外出', '14:00', '18:00')],
    ['09:00', '12:00', '14:00', '18:00']
  )
  assert.equal(day.punches.length, 4)
  assert.equal(day.workedSeconds, 3 * 3600)
  assert.equal(day.businessSeconds, 4 * 3600)
  assert.equal(day.recognizedSeconds, 7 * 3600)
  assert.equal(day.absenceSeconds, 0)
  assert.equal(day.pending, false)
})

void test('interior outing does not excuse unrelated missing punch or invent remaining work', () => {
  const { day } = run(
    [note('外出', '10:00', '11:00')],
    ['12:00', '14:00', '18:00']
  )
  assert.equal(day.workedSeconds, 4 * 3600)
  assert.equal(day.businessSeconds, 3600)
  assert.equal(day.recognizedSeconds, 5 * 3600)
  assert.equal(day.pending, true)
})

void test('every leave type has its own duration and stays outside recognized work and payroll', () => {
  for (const type of leaveTypes) {
    const { day, reports } = run(
      [note(type)],
      ['09:00', '12:00', '14:00', '18:00']
    )
    assert.equal(day.expectedSeconds, 7 * 3600)
    assert.equal(day.leaveSeconds, 7 * 3600)
    assert.equal(day.recognizedSeconds, 0)
    assert.equal(day.workedSeconds, 0)
    leaveTypes.forEach((key) =>
      assert.equal(day.leaveByTypeSeconds[key], key === type ? 7 * 3600 : 0)
    )
    const heading = type === '请假' ? '一般请假小时' : type + '小时'
    const row = reports.summaryRows.find((row) => row[0] === 'A')!
    assert.equal(row[reports.summaryRows[0].indexOf(heading)], 7)
    assert.equal(row[6], 0)
  }
})

void test('rest-day outings and leave remain zero duration pending review, not automatic overtime', () => {
  for (const type of ['外出', '年假'] as const) {
    const { day } = run([note(type)], [], (w) => (w.rules.restDates = [date]))
    assert.equal(day.rest, true)
    assert.equal(day.expectedSeconds, 0)
    assert.equal(day.businessSeconds, 0)
    assert.equal(day.leaveSeconds, 0)
    assert.equal(day.recognizedSeconds, 0)
    assert.equal(day.overtimeSeconds, 0)
    assert.equal(day.pending, true)
  }
})

void test('overlapping business and leave are rejected; different employees and month totals stay isolated', () => {
  assert.throws(
    () => run([note('外出'), note('年假', '10:00', '11:00', 'leave')]),
    /重叠/
  )
  const { day, days, reports } = run([note('外出')])
  assert.equal(
    days.find((d) => d.employee === 'B' && d.date === date)!.businessSeconds,
    0
  )
  const total = reports.summaryRows.at(-1)!,
    header = reports.summaryRows[0]
  assert.equal(total[header.indexOf('因公外出小时')], 7)
  assert.equal(total[header.indexOf('认可工作合计小时')], 7)
  assert.equal(day.leaveSeconds, 0)
  assert.ok(Number(total[header.indexOf('休息日天数')]) > 0)
})

void test('absence is separate from business, and split leave classifications sum without duplication', () => {
  const { day } = run([
    note('年假', '09:00', '12:00'),
    note('调休', '14:00', '18:00', 'afternoon'),
  ])
  assert.equal(day.leaveByTypeSeconds.年假, 3 * 3600)
  assert.equal(day.leaveByTypeSeconds.调休, 4 * 3600)
  assert.equal(day.leaveSeconds, 7 * 3600)
  assert.equal(day.recognizedSeconds, 0)
  const absence = run([note('旷工')]).day
  assert.equal(absence.absenceSeconds, 7 * 3600)
  assert.equal(absence.leaveSeconds, 0)
  assert.equal(absence.recognizedSeconds, 0)
})

void test('legacy result upgrade retains original source, notes and old versions, and is idempotent', async () => {
  const rows = JSON.parse(
    readFileSync(
      new URL('./fixtures/attendance-blocks.json', import.meta.url),
      'utf8'
    )
  )
  const book = utils.book_new()
  utils.book_append_sheet(book, utils.aoa_to_sheet(rows), 'Sheet1')
  let p = createProject(
    write(book, { type: 'buffer', bookType: 'xlsx' }),
    'test.xlsx',
    'attendance'
  )
  const w = defaultWorkspace(true)
  w.supplements = [{ ...note('外出'), employee: 'E001', date: '2026-10-02' }]
  p = persistAttendance(p, {
    ...p.modules.attendance,
    calculated: true,
    config: { ...p.modules.attendance.config, month: '2026-10' },
    workbench: w,
  })
  delete p.modules.attendance.calculationPolicy
  const oldId = p.modules.attendance.detailId!,
    count = p.versions.length,
    raw = p.bytes.slice()
  // Model the old exported schema, leaving its immutable historical rows untouched during upgrade.
  versionById(p, oldId).rows = versionById(p, oldId).rows.map((row) =>
    row.slice(0, 20)
  )
  const historical = structuredClone(versionById(p, oldId))
  const next = upgradeAttendancePolicy(p)
  assert.equal(next.modules.attendance.calculationPolicy, attendancePolicy)
  assert.equal(next.versions.length, count + 2)
  assert.deepEqual(versionById(next, oldId), historical)
  assert.equal(next.modules.attendance.inputId, p.modules.attendance.inputId)
  assert.deepEqual(next.bytes, raw)
  assert.deepEqual(next.modules.attendance.workbench, w)
  assert.equal(upgradeAttendancePolicy(next), next)
  const restored = await unpackProject(await packProject(next))
  assert.equal(restored.version, 3)
})
