import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace, type AttendanceSource, type AttendanceWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { saveSupplement } from '../src/domain/attendance-workbench/records.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { changePunchSelection } from '../src/domain/attendance-workbench/punch-selection.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'

/** 构造帮助使用的独立合成班次，按单条登记、选卡和复算的正式入口验算。 */
function example(four: boolean, rest: string | null, raw: string[]) {
  const date = '2026-11-20', month = '2026-11', employee = '001'
  const source: AttendanceSource = { layout: 'mapped', employees: [{ id: employee, name: '示例员工', department: '' }], issues: [], occupiedCells: raw.length,
    punches: raw.map(/* 每张真实卡点保留独立标识。 */ (t,i) => ({ id: 'p'+i, employee, date, cell: 'A'+(i+1), raw: t, seconds: seconds(t) })) }
  let w = defaultWorkspace(four)
  for (const [i,t] of ['08:00','12:00','13:00','17:00'].entries()) w.rules.points[i].scheduled = t
  w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
  if (rest) w = saveSupplement(w, { id: 'rest', employee, date, type: '休息日确认', start: rest, end: '17:00', reason: '单位通知', confirmSchedule: true }, source.employees, month)
  /** 按实例员工与日期读取实际结果。 */
  const day = (state: AttendanceWorkspace) => calculateWorkbench(source,month,state).find(/* 锁定示例日期。 */ d => d.date === date)!
  /** 在对应的下班节点使用已核实的卡点。 */
  const select = (state: AttendanceWorkspace, id: string) => changePunchSelection(source, month, state, employee, date, four ? 1 : 3, id, '核实离岗时间')
  return { w, source, date, month, employee, day, select }
}

void test('帮助示例：上午仅一张卡时两种模式均待核对，补录核实时间后均为四小时', /* 在两卡与四卡下复查上午缺卡的两个阶段。 */ () => {
  for (const four of [true,false]) {
    const e = example(four, '13:00', ['08:00'])
    const before = e.day(e.w)
    assert.equal(before.pending, true)
    assert.ok(before.statuses.includes('缺卡'))
    assert.equal(before.earlySeconds, 0)
    assert.equal(before.workedSeconds, 0)
    assert.equal(before.selected[four ? 1 : 3], null)
    let w = saveSupplement(e.w, { id:'noon', employee:e.employee, date:e.date, type:'补卡', start:'12:00', end:'12:00', reason:'核实中午离岗' }, e.source.employees,e.month)
    const after = e.day(w)
    const card = after.punches.find(/* 定位已登记的中午卡。 */ p => p.manual && p.seconds === seconds('12:00'))!
    if (!four) assert.equal(after.selected[3]?.id, card.id)
    if (after.selected[four ? 1 : 3]?.id !== card.id) w = e.select(w, card.id)
    assert.equal(e.day(w).workedSeconds, 4*3600)
    assert.equal(e.day(w).earlySeconds, 0)
    assert.equal(e.day(w).pending, false)
  }
})
void test('帮助示例：十一点起放假与仅下午放假产生不同早退结果', /* 检查真实八点与十一点的卡，不把午休算作早退。 */ () => {
  for (const four of [true,false]) for (const [rest, early] of [['11:00',0],['13:00',3600]] as const) {
    const e = example(four, rest, ['08:00','11:00'])
    const d = e.day(e.select(e.w,'p1'))
    assert.equal(d.workedSeconds, 3*3600)
    assert.equal(d.earlySeconds, early)
  }
})
void test('先补中午卡，再按调休、年假或单位安排登记下午，两卡和四卡均按事实归类', /* 按界面的两次保存顺序验算每种下午安排。 */ () => {
  for (const four of [true, false]) for (const type of ['调休', '年假', '休息日确认'] as const) {
    const e = example(four, null, ['08:00'])
    const common = { employee: e.employee, date: e.date, reason: '已核实' }
    let w = saveSupplement(e.w, { ...common, id: 'noon', type: '补卡', start: '12:00', end: '12:00' }, e.source.employees, e.month)
    w = saveSupplement(w, { ...common, id: 'pm', type, start: '13:00', end: '17:00', confirmSchedule: true }, e.source.employees, e.month)
    const d = e.day(w)
    const card = d.punches.find(/* 定位已核实的下班补卡。 */ p => p.manual && p.seconds === seconds('12:00'))!
    const node = four ? 1 : 3
    if (d.selected[node]?.id !== card.id) w = e.select(w, card.id)
    const final = e.day(w)
    assert.equal(final.workedSeconds, 4 * 3600)
    assert.equal(final.leaveSeconds, type === '休息日确认' ? 0 : 4 * 3600)
    if (type !== '休息日确认') assert.equal(final.leaveByTypeSeconds[type], 4 * 3600)
    assert.equal(final.pending, false)
  }
})
