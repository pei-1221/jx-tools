import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { makeMetricReports, dayHourMetrics, visibleMetricColumns, hourMetricColumns, metricMatrix } from '../src/domain/attendance-workbench/report-metrics.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource, Supplement } from '../src/domain/attendance-workbench/types.ts'
import { hours, monthDates, seconds } from '../src/domain/attendance-workbench/time.ts'
import { isRestDate } from '../src/domain/attendance-workbench/calendar.ts'
import { changePunchSelection } from '../src/domain/attendance-workbench/punch-selection.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'
import { read, utils } from 'xlsx'
import { strFromU8, unzipSync } from 'fflate'

const month = '2026-10'
/** 生成带午休的两卡制完整月份及报表对照样例。 */
function fixture() {
  const w = defaultWorkspace(false)
  w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
  const source: AttendanceSource = { layout: 'mapped', occupiedCells: 44, issues: [], employees: [{ id: '001', name: '合成甲', department: '测试' }], punches: [] }
  for (const date of monthDates(month).filter(/* 按工作日历筛除休息日。 */ d => !isRestDate(d, w.rules))) {
    for (const t of ['09:00', '18:00']) source.punches.push({ id: date + t, employee: '001', date, seconds: seconds(t), cell: 'A1', raw: t })
  }
  return { w, source }
}
/** 构造带员工、日期、时段与依据的合成补录记录。 */
const note = (date: string, type: Supplement['type'], start = '09:00', end = '18:00'): Supplement => ({ id: date + type, date, employee: '001', type, start, end, reason: '合成核实', confirmSchedule: true })
void test('fixed calendar expected hours; hierarchy closes and rest-day business adds explained eight hours', /* 固定日历应出勤与分层指标核对，休息日外出增量单独解释。 */ () => {
  const { w, source } = fixture()
  w.supplements = [note('2026-10-03', '外出')]
  const snapshot = structuredClone({ w, source }), results = calculateWorkbench(source, month, w)
  const { hourMetrics, dayMetrics } = makeMetricReports(source, results, month, w)
  const r = hourMetrics.rows[0]
  assert.equal(r.expected, 176); assert.equal(r.recognized, 184)
  assert.equal(r.worked, 176); assert.equal(r.business, 8)
  assert.equal(r.restBusiness, 8); assert.equal(r.weekdayBusiness, 0)
  assert.match(String(r.explanation), /多8h.*10-03：休息日出勤认可8h/)
  const d = dayMetrics.rows[0]
  assert.equal(Number(d.attendance) + Number(d.leave) + Number(d.rest) + Number(d.absence) + Number(d.unknown), 31)
  assert.equal(d.attendance, 23); assert.equal(d.rest, 8)
  assert.deepEqual({ w, source }, snapshot)
  w.rules.workDates = ['2026-10-03']
  const next = makeMetricReports(source, calculateWorkbench(source, month, w), month, w).hourMetrics.rows[0]
  assert.equal(next.expected, 184); assert.equal(next.weekdayBusiness, 8); assert.equal(next.restBusiness, 0)
})
void test('equal totals cannot hide rest-day work offsetting working-day early departure', /* 即使工时合计相同，也须揭示休息日工作与工作日早退的抵消。 */ () => {
  const { w, source } = fixture()
  source.punches.find(/* 按唯一源卡标识找到指定日的十八点离岗卡。 */ p => p.id === '2026-10-01' + '18:00')!.seconds = seconds('17:00')
  w.supplements = [note('2026-10-03', '外出', '09:00', '10:00'), note('2026-10-03', '休息日确认', '10:00', '18:00')]
  const r = makeMetricReports(source, calculateWorkbench(source, month, w), month, w).hourMetrics.rows[0]
  assert.equal(r.recognized, 176); assert.equal(r.early, 1)
  assert.match(String(r.explanation), /早退1h/); assert.match(String(r.explanation), /休息日出勤认可1h/)
  assert.equal(r.unknown, 0)
})
void test('approved partial rest retains .5 attendance and real two hours; rest excludes lunch and calendar rest', /* 已批半休保留半天出勤和两小时实绩，休息扣除午休及日历休息。 */ () => {
  const { w, source } = fixture(), date = '2026-10-28'
  w.supplements = [note(date, '休息日确认', '11:00')]
  source.punches.find(/* 按唯一源卡标识找到指定日的十八点离岗卡。 */ p => p.id === date + '18:00')!.seconds = seconds('11:00')
  const next = changePunchSelection(source, month, w, '001', date, 3, date + '18:00', '已核实')
  const results = calculateWorkbench(source, month, next), day = results.find(/* 提取指定日期的计算结果。 */ d => d.date === date)!
  assert.equal(day.workedSeconds, 7200)
  assert.equal(dayHourMetrics(day, next).rest, 21600)
  const r = makeMetricReports(source, results, month, next)
  assert.equal(r.hourMetrics.rows[0].expected, 176)
  assert.equal(r.hourMetrics.rows[0].recognized, 170)
  assert.equal(r.hourMetrics.rows[0].rest, 6)
  assert.equal(r.dayMetrics.rows[0].attendance, 21.5)
  assert.equal(r.dayMetrics.rows[0].rest, 9.5)
  assert.equal(r.hourMetrics.rows[0].unknown, 0)
})
void test('missing punches are unknown, not absence; classified holidays use actual unequal half lengths', /* 缺卡保留未知状态，各类休假按实际半天长度计算。 */ () => {
  const { w, source } = fixture()
  w.supplements = [note('2026-10-01', '年假', '13:00'), note('2026-10-02', '旷工', '09:00', '12:00')]
  source.punches = source.punches.filter(/* 去掉指定工作日的离岗卡，构造缺卡场景。 */ p => p.id !== '2026-10-05' + '18:00')
  const r = makeMetricReports(source, calculateWorkbench(source, month, w), month, w)
  assert.equal(r.hourMetrics.rows[0].leave, 5); assert.equal(r.hourMetrics.rows[0].leave1, 5)
  assert.equal(r.dayMetrics.rows[0].leave1, .5)
  assert.equal(r.hourMetrics.rows[0].absence, 3)
  assert.equal(r.hourMetrics.rows[0].unknown, 8)
  assert.equal(r.dayMetrics.rows[0].unknown, 1)
  assert.match(String(r.hourMetrics.rows[0].explanation), /未确认8h/)
  assert.equal(r.hourMetrics.rows[0].early, 0)
})
void test('non-hour and nested columns stay out of default view; direct children follow each parent', /* 默认工时视图排除非工时及嵌套列，展开顺序应与父子关系一致。 */ () => {
  const defaults = visibleMetricColumns(hourMetricColumns, false, [])
  assert.deepEqual(defaults.map(/* 提取报表指标的稳定键，用于核对显示列。 */ c => c.key), ['id','name','department','expected','explanation','recognized','leave','rest','absence','unknown','late','early','overtime'])
  const second = visibleMetricColumns(hourMetricColumns, true, [])
  assert.ok(second.some(/* 检查所选指标列表中是否已包含目标工时层级。 */ c => c.key === 'worked')); assert.ok(!second.some(/* 检查所选指标列表中是否已包含目标工时层级。 */ c => c.key === 'weekdayWorked'))
  const third = visibleMetricColumns(hourMetricColumns, true, ['worked'])
  const i = third.findIndex(/* 找到打卡工时父指标的位置以核对展开次序。 */ c => c.key === 'worked')
  assert.deepEqual(third.slice(i, i + 3).map(/* 提取报表指标的稳定键，用于核对显示列。 */ c => c.key), ['worked','weekdayWorked','restWorked'])
  assert.ok(third.every(/* 检查工时展示列均不带天数名称。 */ c => !c.label.includes('天数')))
  const css = readFileSync(new URL('../src/attendance/metric-table.css', import.meta.url), 'utf8')
  assert.ok(!css.includes('tr:hover')); assert.ok(!css.includes('nth-child'))
  assert.ok(!css.includes('font-size:')); assert.ok(!css.includes('selected'))
})
void test('export uses identical metrics and header-only hierarchy styles; expected persists in legacy summary', /* 导出与页面共用指标，仅标题应用层级样式，旧汇总仍保留应出勤。 */ () => {
  const { w, source } = fixture()
  w.supplements = [note('2026-10-01', '休息日确认')]
  w.journal = [{ at: '2026-10-01T10:00:00Z', action: '新增', after: w.supplements[0] }]
  const report = makeAttendanceReports(source, calculateWorkbench(source, month, w), month, w)
  assert.equal(report.summaryRows[1][3], 176)
  const bytes = exportTables(report.reportSheets), book = read(bytes, { type: 'array' })
  for (const [sheet, metrics] of [['工时表', report.hourMetrics], ['天数统计', report.dayMetrics]] as const) {
    const rows = utils.sheet_to_json(book.Sheets[sheet], { header: 1 }) as unknown[][]
    assert.equal(rows[2][4], '说明')
    const expected = metricMatrix(metrics)
    expected.forEach(/* 将报表每一数据行与对应导出单元格逐列对照。 */ (r, i) => assert.deepEqual(rows[i + 2].slice(0, r.length), r))
  }
  const hourRows = utils.sheet_to_json<unknown[]>(book.Sheets['工时表'], { header: 1 })
  const supplements = hourRows.findIndex(row => row[0] === '补充记录')
  const journal = hourRows.findIndex(row => row[0] === '补充记录修改历史')
  assert.ok(hourRows[2].includes('排休工时(h)'))
  assert.equal(hourRows[supplements + 2][2], '排休')
  assert.deepEqual(JSON.parse(String(hourRows[journal + 2][3])), { ...w.supplements[0], type: '排休' })
  assert.equal(w.journal[0].after?.type, '休息日确认')
  assert.equal(report.hourMetrics.rows[0].rest, 8)
  assert.equal(report.dayMetrics.rows[0].rest, 10)
  const files = unzipSync(bytes), styles = strFromU8(files['xl/styles.xml'])
  for (const c of ['FFF4CC','E4EFFF','E3F5F1']) assert.ok(styles.includes(c))
  const rows = calculateWorkbench(source, month, w)
  assert.equal(report.hourMetrics.total.worked, hours(rows.reduce(/* 汇总未经显示取整的每日打卡工时秒数。 */ (n, d) => n + d.workedSeconds, 0)))
})

void test('web shows only exceptional notes; export ends in nonzero full summary for both reports', /* 页面展示异常说明，两类导出的末尾须保留完整非零汇总。 */ () => {
  const { w, source } = fixture()
  let reports = makeMetricReports(source, calculateWorkbench(source, month, w), month, w)
  assert.equal(reports.dayMetrics.rows[0].explanation, '—')
  assert.equal(reports.hourMetrics.rows[0].explanation, '—')
  for (const report of [reports.dayMetrics, reports.hourMetrics]) {
    const matrix = metricMatrix(report)
    assert.equal(matrix[0].at(-1), '汇总说明')
    assert.match(String(matrix[1].at(-1)), /应出勤/)
    assert.doesNotMatch(String(matrix[1].at(-1)), /因公外出0|休假0|旷工0|未确认0|待确认0|待核对0/)
  }
  source.punches = source.punches.filter(/* 去掉指定工作日的离岗卡，构造缺卡场景。 */ p => p.id !== '2026-10-05' + '18:00')
  reports = makeMetricReports(source, calculateWorkbench(source, month, w), month, w)
  assert.match(String(reports.dayMetrics.rows[0].explanation), /待确认1天/)
  assert.doesNotMatch(String(reports.dayMetrics.rows[0].explanation), /应出勤|实际出勤/)
  assert.match(String(reports.hourMetrics.rows[0].explanation), /未确认8h/)
})

void test('reports recalculate cached pre-merge day classifications from the original employee records', () => {
  const { w, source } = fixture()
  const date = '2026-10-28'
  w.rules.mode = 'four'
  w.supplements = [
    { ...note(date, '事假', '09:00', '10:00'), id: 'first', originalType: '请假' },
    { ...note(date, '事假', '10:00', '12:00'), id: 'second' },
  ]
  const fresh = calculateWorkbench(source, month, w)
  const old = structuredClone(fresh)
  const oldDay = old.find(day => day.date === date)!
  Object.assign(oldDay.leaveByTypeSeconds, { 请假: 3600, 事假: 7200 })
  oldDay.transferCounts = Array(13).fill(0)
  oldDay.statuses = ['待核对']
  oldDay.pending = true
  const snapshot = structuredClone(oldDay)
  const expected = makeAttendanceReports(source, fresh, month, w)
  const actual = makeAttendanceReports(source, old, month, w)
  assert.deepEqual(actual, expected)
  assert.deepEqual(makeMetricReports(source, old, month, w).dayMetrics, expected.dayMetrics)
  assert.equal(actual.dayMetrics.rows[0].leave4, 0.5)
  assert.equal(actual.hourMetrics.rows[0].leave4, 3)
  assert.deepEqual(oldDay, snapshot)
})

void test('one hour of personal leave is classified by hours but still leaves a mixed half day pending', () => {
  const { w, source } = fixture()
  const date = '2026-10-28'
  w.rules.mode = 'four'
  w.supplements = [note(date, '事假', '09:00', '10:00')]
  source.punches = source.punches.filter(punch => punch.date !== date)
  for (const time of ['10:00', '12:00', '14:00', '18:00']) {
    source.punches.push({ id: date + time, date, employee: '001', seconds: seconds(time), cell: 'A1', raw: time })
  }
  const day = calculateWorkbench(source, month, w, [date])[0]
  const { hourMetrics, dayMetrics } = makeMetricReports(source, [day], month, w)
  assert.equal(hourMetrics.rows[0].leave4, 1)
  assert.equal(hourMetrics.rows[0].recognized, 6)
  assert.equal(dayMetrics.rows[0].unknown, 0.5)
  assert.equal(dayMetrics.rows[0].leave4, 0)
  assert.ok(day.sessions[0].partialStatuses.includes('事假'))
  assert.ok(day.sessions[0].issues.includes('半天天数待确认'))
})
