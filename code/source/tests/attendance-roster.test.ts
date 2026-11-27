import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace, type AttendanceSource, type AttendanceWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { resolveSchedule, templateRoster, updateBaseRules, validateRoster, type Adjustment } from '../src/domain/attendance-workbench/roster.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { changePunchSelection } from '../src/domain/attendance-workbench/punch-selection.ts'

const person = { id: '01', name: '周航', department: '办公室' }, other = { id: '02', name: '林悦', department: '仓库' }
const monday = '2026-11-02', all = { by: 'all' as const, value: '' }
const source: AttendanceSource = { layout: 'mapped', employees: [person, other], issues: [], occupiedCells: 2, punches: [8, 18].map(h => ({ id: 'p' + h, employee: person.id, date: monday, seconds: h * 3600, cell: 'A' + h, raw: String(h) })) }
/** 构造跨月复用的两卡、四卡混合班次，以同一数据核对小时明细与导出。 */
function roster(adjustments: Adjustment[]): AttendanceWorkspace {
  const w = defaultWorkspace(false)
  return { ...w, roster: { name: '每周一早到', plan: { groups: [{ ...all, rules: w.rules }, { by: 'department', value: '仓库', rules: defaultWorkspace(true).rules }], adjustments } } }
}
const week: Adjustment = { ...all, period: 'week', when: '1', start: '08:00' }
void test('月份、字段和范围各自匹配；休息日按项目日历，单日排班不写入跨月模板', () => {
  const w = roster([week, { ...week, by: 'department', value: '办公室', start: '08:30' }, { ...week, by: 'employee', value: '01', start: '08:10' }, { ...all, period: 'date', when: monday, end: '17:30' }])
  const m = resolveSchedule(w, person, monday)
  assert.equal(m.rules.points[0].scheduled, '08:10')
  assert.equal(m.rules.points[3].scheduled, '17:30')
  assert.equal(resolveSchedule(w, person, '2026-11-03').rules.points[0].scheduled, '09:00')
  const sunday = resolveSchedule(w, person, '2026-11-08')
  assert.equal(sunday.rest, true)
  assert.equal(sunday.scheduledRest, false)
  w.rules.restDates = [monday]
  w.roster!.plan.adjustments.pop()
  assert.equal(resolveSchedule(w, person, monday).rest, true)
  assert.equal(resolveSchedule(w, person, monday).scheduledRest, true)
  w.roster!.plan.adjustments.push({ ...all, period: 'date', when: monday, start: '09:00' })
  assert.equal(resolveSchedule(w, person, monday).rest, false)
  assert.equal(resolveSchedule(w, person, monday).scheduledRest, false)
  assert.ok(templateRoster(w.roster!.plan).adjustments.every(a => a.period === 'week'))
  assert.deepEqual(templateRoster(w.roster!.plan.groups).adjustments, [])
})
void test('相同时间格式不触发预警；冲突阻断整月计算，人工选择后可重算', () => {
  const w = roster([week, { ...week, start: '08:00:00' }])
  assert.equal(resolveSchedule(w, person, monday).issue, undefined)
  w.roster!.plan.adjustments[1].start = '08:30'
  assert.deepEqual(resolveSchedule(w, person, monday).indices, [0, 1])
  assert.throws(() => calculateWorkbench(source, '2026-11', w), /同级规则冲突/)
  w.roster!.plan.adjustments.push({ ...all, period: 'date', when: monday, start: '09:00' })
  assert.equal(resolveSchedule(w, person, monday).issue, undefined)
  w.roster!.plan.adjustments.splice(1, 1)
  assert.equal(calculateWorkbench(source, '2026-11', w).length, 60)
})
void test('人工核对及混合班次报表使用每日实际起止，应出勤含当月五个周一', () => {
  const w = roster([week]), results = calculateWorkbench(source, '2026-11', w), day = results.find(d => d.employee === '01' && d.date === monday)!
  assert.equal(day.expectedSeconds, 10 * 3600)
  assert.equal(day.workedSeconds, 10 * 3600)
  const report = makeAttendanceReports(source, results, '2026-11', w)
  assert.equal(report.hourMetrics.rows[0].expected, 21 * 9 + 5)
  assert.deepEqual(report.monthlyRows.slice(1).map(row => row[3]), ['全天', '上午', '下午'])
  assert.equal(report.reportSheets.find(s => s.name === '考勤明细')?.merges?.length, 3)
  const reviewed = changePunchSelection(source, '2026-11', w, person.id, monday, 0, 'p8', '核对原打卡')
  assert.equal(reviewed.punchOverrides?.[0].mode, 'two')
})

void test('修改基础班次保留部门专属时间，公共取卡配置同步，日期例外留在本月', () => {
  const original = roster([])
  const employeeGroup = original.roster!.plan.groups[1]
  employeeGroup.rules.points[0].scheduled = '08:00'
  const next = structuredClone(original.rules)
  next.points[0].scheduled = '08:30'
  next.points[0].to = '11:30'
  next.restDates = [monday]
  const saved = updateBaseRules(original, next)
  assert.deepEqual(saved.rules.restDates, [monday])
  assert.deepEqual(saved.roster!.plan.groups.map(group => group.rules.points[0].scheduled), ['08:30', '08:00'])
  assert.ok(saved.roster!.plan.groups.every(group => group.rules.points[0].to === '11:30' && !group.rules.restDates.length))
  assert.equal(original.rules.points[0].to, '11:00')
})

void test('指定日期分段须覆盖原班次，冲突与断档可定位，跨月方案排除指定日期', () => {
  const segments: NonNullable<Adjustment['segments']> = [
    {kind:'work', start:'09:00', end:'11:00', until:'11:15'}, {kind:'rest', start:'11:00', end:'18:00'},
  ]
  const daily: Adjustment = {...all, period:'date', when:monday, segments}
  const w = roster([week, daily]), plan = w.roster!.plan
  // 周一的周规则把上班提前到了08:00，当日规则须覆盖追加的原班次。
  assert.match(resolveSchedule(w, person, monday).issue!, /须覆盖原班次 08:00/)
  plan.adjustments.shift()
  assert.deepEqual(resolveSchedule(w, person, monday).segments, segments)
  plan.adjustments.push({...daily, rest:true, segments:undefined})
  assert.deepEqual(resolveSchedule(w, person, monday).indices, [0, 1])
  assert.deepEqual(templateRoster(plan).adjustments, [])
  assert.throws(() => validateRoster({...plan, adjustments: [{...daily, period:'week', when:'1'}]}), /仅指定日期/)
  assert.throws(() => validateRoster({...plan, adjustments: [{...daily, segments: [segments[0], {...segments[1], start:'11:01'}]}]}), /衔接/)
})
