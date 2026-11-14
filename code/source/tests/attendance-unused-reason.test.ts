import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource } from '../src/domain/attendance-workbench/types.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import { changePunchSelection } from '../src/domain/attendance-workbench/punch-selection.ts'

function setup(four = false, times = ['08:05', '11:18'], date = '2026-10-28') {
  const w = defaultWorkspace(four)
  w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
  const source: AttendanceSource = { layout: 'mapped', occupiedCells: times.length, issues: [],
    employees: [{ id: '1', name: '甲', department: 'A' }],
    punches: times.map((time, i) => ({ id: 'p' + i, employee: '1', date, seconds: seconds(time), cell: 'A' + i, raw: time })) }
  const result = (workspace = w) => calculateWorkbench(source, '2026-10', workspace).find(d => d.date === date)!
  return { w, source, result, date }
}
void test('outside-window explanation includes actual configured windows, with unchanged leave and work hours', () => {
  const { w, result, date } = setup()
  w.supplements = [{ id: 'leave', employee: '1', date, type: '调休', start: '13:00', end: '18:00', reason: '已核实', confirmSchedule: true }]
  const day = result()
  assert.match(day.unused[0].reason, /不在任何取卡窗口/)
  assert.match(day.unused[0].reason, /16:00—23:00/)
  assert.equal(day.workedSeconds, 10800); assert.equal(day.leaveSeconds, 18000)
  w.rules.points[3].from = '15:00'
  assert.match(result().unused[0].reason, /15:00—23:00/)
})
void test('rest day, confirmed rest, duplicate, earliest/latest and manual replacement have distinct explanations', () => {
  const rest = setup(false, ['08:05', '18:00'], '2026-10-04')
  assert.match(rest.result().unused[0].reason, /规则休息日，尚未确认出勤/)
  rest.w.supplements = [{ id: 'r', employee: '1', date: rest.date, type: '休息日确认', start: '09:00', end: '18:00', reason: '确认休息', confirmSchedule: true }]
  assert.match(rest.result().unused[0].reason, /当天已确认休息/)
  const { w, source, result, date } = setup(false, ['08:05', '08:05', '09:00', '17:30', '18:00'])
  const day = result()
  assert.match(day.unused.find(u => u.punch.id === 'p1')!.reason, /重复/)
  assert.match(day.unused.find(u => u.punch.id === 'p2')!.reason, /最早卡，已采用 08:05/)
  assert.match(day.unused.find(u => u.punch.id === 'p3')!.reason, /最晚卡，已采用 18:00/)
  const manual = changePunchSelection(source, '2026-10', w, '1', date, 0, 'p2', '核实')
  assert.match(result(manual).unused.find(u => u.punch.id === 'p0')!.reason, /已人工选用 09:00/)
})
void test('four-punch noon interval explains threshold and selected morning departure', () => {
  const { w, result } = setup(true, ['08:05', '12:03', '12:04', '13:00', '18:00'])
  w.rules.gapMinutes = 30
  const unused = result().unused.find(u => u.punch.id === 'p2')!
  assert.match(unused.reason, /12:03 至少间隔 30 分钟/)
  assert.match(unused.reason, /最早可取 12:33/)
})
