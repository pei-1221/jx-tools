import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource } from '../src/domain/attendance-workbench/types.ts'
import { attendanceConfirmation, confirmAttendancePunches } from '../src/domain/attendance-workbench/attendance-confirmation.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { countDay } from '../src/domain/attendance-workbench/day-counts.ts'
import { plannedAttendance } from '../src/domain/attendance-workbench/calendar.ts'
import { saveSupplement, removeSupplement } from '../src/domain/attendance-workbench/records.ts'
import { validateWorkspace } from '../src/domain/attendance-workbench/rules.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import { bulkTemplate, inspectBulk, applyBulk } from '../src/domain/attendance-bulk.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'

const month = '2026-10', date = '2026-10-04'
const binding = { projectId: 'test', inputId: 'original', month }
function setup(four = false, stamps = ['08:15', '12:03', '13:54', '18:35']) {
  const w = defaultWorkspace(four)
  w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
  const source: AttendanceSource = { layout: 'mapped', occupiedCells: stamps.length, issues: [],
    employees: [{ id: '001', name: '甲', department: 'A' }, { id: '002', name: '乙', department: 'B' }],
    punches: stamps.map((s, i) => ({ id: 'p' + i, employee: '001', date, seconds: seconds(s), cell: 'A' + i, raw: s })) }
  return { w, source }
}
void test('rest-day confirmation uses real two/four cards, preserves calendar expected hours and isolates employee/date', () => {
  for (const four of [false, true]) {
    const { w, source } = setup(four), original = structuredClone({ w, source })
    const choices: Record<number, string> = four ? { 0: 'p0', 1: 'p1', 2: 'p2', 3: 'p3' } : { 0: 'p0', 3: 'p3' }
    const next = confirmAttendancePunches(source, month, w, '001', date, choices, '核实实际出勤')
    const before = calculateWorkbench(source, month, w), after = calculateWorkbench(source, month, next)
    const day = after.find(d => d.employee === '001' && d.date === date)!
    assert.equal(day.pending, false)
    assert.equal(day.workedSeconds, (four ? 7 : 8) * 3600)
    assert.equal(day.recognizedSeconds, day.workedSeconds)
    assert.equal(countDay(day, next)[1], 1)
    assert.equal(countDay(day, next)[0], 0)
    assert.deepEqual(plannedAttendance(w.rules, month), plannedAttendance(next.rules, month))
    assert.deepEqual(after.filter(d => d.employee !== '001' || d.date !== date), before.filter(d => d.employee !== '001' || d.date !== date))
    assert.deepEqual({ w, source }, original)
    assert.equal(next.supplements.filter(n => n.type === '补卡').length, 0)
    validateWorkspace(JSON.parse(JSON.stringify(next)))
    assert.deepEqual(calculateWorkbench(source, month, JSON.parse(JSON.stringify(next))), after)
    const removed = removeSupplement(next, next.supplements[0].id, '撤销错误确认')
    assert.equal(calculateWorkbench(source, month, removed).find(d => d.employee === '001' && d.date === date)!.workedSeconds, 0)
  }
})
void test('missing and outside-window cards remain pending, manual real choice resolves without altering windows', () => {
  const { w, source } = setup(false, ['08:15', '11:00'])
  const automatic = confirmAttendancePunches(source, month, w, '001', date, {}, '核实')
  const day = calculateWorkbench(source, month, automatic).find(d => d.employee === '001' && d.date === date)!
  assert.equal(day.pending, true); assert.equal(day.workedSeconds, 0); assert.equal(day.earlySeconds, 0)
  const manual = confirmAttendancePunches(source, month, w, '001', date, { 0: 'p0', 3: 'p1' }, '核实11点离开')
  const selected = calculateWorkbench(source, month, manual).find(d => d.employee === '001' && d.date === date)!
  assert.equal(selected.workedSeconds, 7200); assert.equal(selected.earlySeconds, 7 * 3600)
  assert.deepEqual(manual.rules, w.rules)
})
void test('half-day approved rest remains effective and prevents counting a full day', () => {
  const { w, source } = setup(false, ['08:15', '12:03'])
  const rest = saveSupplement(w, { id: 'rest', employee: '001', date, type: '休息日确认', start: '13:00', end: '18:00', reason: '批准休息', confirmSchedule: true }, source.employees, month)
  const next = confirmAttendancePunches(source, month, rest, '001', date, { 0: 'p0', 3: 'p1' }, '上午实际出勤')
  const day = calculateWorkbench(source, month, next).find(d => d.employee === '001' && d.date === date)!
  assert.equal(day.workedSeconds, 3 * 3600); assert.equal(day.pending, false)
  assert.equal(countDay(day, next)[1], .5); assert.equal(countDay(day, next)[11], .5)
})
void test('reject wrong employee, workday, empty evidence, absent punches, conflicting card order and full rest', () => {
  const { w, source } = setup()
  assert.throws(() => attendanceConfirmation(source, month, w, '001', date, ''), /依据/)
  assert.throws(() => attendanceConfirmation(source, month, w, '002', date, '核实'), /没有打卡/)
  assert.throws(() => attendanceConfirmation(source, month, w, '001', '2026-10-05', '核实'), /工作日/)
  assert.throws(() => confirmAttendancePunches(source, month, w, '001', date, { 0: 'p3', 3: 'p0' }, '核实'), /顺序/)
  assert.throws(() => confirmAttendancePunches(source, month, w, '001', date, { 0: 'p0', 3: 'p0' }, '核实'), /顺序/)
  assert.throws(() => confirmAttendancePunches(source, month, w, '001', date, { 0: 'fake' }, '核实'), /真实/)
  const rest = saveSupplement(w, { id: 'r', employee: '001', date, type: '休息日确认', start: '09:00', end: '18:00', reason: '批准休息', confirmSchedule: true }, source.employees, month)
  assert.throws(() => confirmAttendancePunches(source, month, rest, '001', date, {}, '核实'), /已确认休息/)
})
void test('batch required-time confirmation equals single automatic result, duplicate is skipped, errors stay isolated', async () => {
  const { w, source } = setup()
  const tables = await bulkTemplate(binding, source, [], w)
  tables[1].rows = [...tables[1].rows.slice(0, 10),
    ['001', '甲', date, '', '', '确认出勤', '08:30', '18:00', '核实'],
    ['002', '乙', date, '', '', '确认出勤', '08:30', '18:00', '核实'],
    ['001', '甲', date, '', '', '确认出勤', '', '', '缺少必填时间']]
  const bytes = exportTables(tables)
  const preview = await inspectBulk(bytes, 'test.xlsx', binding, source, w)
  assert.deepEqual(preview.rows.map(r => r.status), ['通过', '错误', '错误'])
  assert.equal(preview.rows[0].selectedPunches, '08:15—18:35'); assert.equal(preview.rows[0].resultText, '认可8h')
  assert.throws(() => applyBulk(preview, w, source, false), /存在错误/)
  const saved = applyBulk(preview, w, source, true)
  const single = confirmAttendancePunches(source, month, w, '001', date, {}, '核实')
  const value = (workspace: typeof w) => calculateWorkbench(source, month, workspace).map(d => [d.employee, d.date, d.workedSeconds, countDay(d, workspace)])
  assert.deepEqual(value(saved), value(single))
  assert.equal((await inspectBulk(bytes, 'test.xlsx', binding, source, saved)).rows[0].status, '重复')
  assert.throws(() => applyBulk(preview, saved, source, true), /已变化/)
})

void test('single and batch confirmation preserve entered ranges and enforce required start/end', async () => {
  const { w, source } = setup()
  const make = (start: string, end: string) => attendanceConfirmation(source, month, w, '001', date, '已核实', 'note', { start, end })
  assert.throws(() => make('', '18:00'), /开始、结束/)
  assert.throws(() => make('09:00', ''), /开始、结束/)
  assert.throws(() => make('18:00', '09:00'), /晚于/)
  const note = make('08:30', '12:00')
  assert.equal(note.start, '08:30'); assert.equal(note.end, '12:00')
  const single = saveSupplement(w, note, source.employees, month)
  const tables = await bulkTemplate(binding, source, [], w)
  tables[1].rows = [...tables[1].rows.slice(0, 10),
    ['001', '甲', date, '', '', '确认出勤', '08:30', '12:00', '已核实']]
  const preview = await inspectBulk(exportTables(tables), 'test.xlsx', binding, source, w)
  assert.equal(preview.rows[0].status, '通过')
  const batch = applyBulk(preview, w, source, false)
  const result = (workspace: typeof w) => calculateWorkbench(source, month, workspace)
    .find(d => d.employee === '001' && d.date === date)!
  assert.deepEqual(result(single).workingIntervals, [[seconds('09:00'), seconds('12:00')]])
  assert.equal(result(single).workedSeconds, result(batch).workedSeconds)
  assert.deepEqual(countDay(result(single), single), countDay(result(batch), batch))
  assert.equal(batch.supplements.some(n => n.type === '补卡'), false)
})
