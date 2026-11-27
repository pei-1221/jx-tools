import { metricMatrix } from '../src/domain/attendance-workbench/report-metrics.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { read, utils } from 'xlsx'
import { strFromU8, unzipSync } from 'fflate'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource, Supplement, AttendanceWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { dayCountHeaders, countDay, dayCountRows } from '../src/domain/attendance-workbench/day-counts.ts'
import { plannedAttendance } from '../src/domain/attendance-workbench/calendar.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { exportTables, importWorkbook, readWorksheet } from '../src/domain/spreadsheet.ts'

const month = '2026-10', date = '2026-10-28'
const source: AttendanceSource = { layout: 'mapped', occupiedCells: 4, issues: [],
  employees: Array.from({ length: 13 }, /* 生成带前导零工号的员工，另用公式形态姓名检查字面值导出。 */ (_, i) => ({ id: String(i + 1).padStart(4, '0'), name: i ? '合成员工' + i : '=1+1', department: '测试' })),
  punches: ['09:00:30', '12:00', '14:00', '18:00'].map(/* 把各时刻换算为当日秒数，附上员工、日期和唯一源卡标识。 */ (time, i) => ({ id: 'p' + i, employee: '0001', date, seconds: seconds(time), cell: 'A' + i, raw: time })) }
/** 构造带员工、日期、时段与依据的合成补录记录。 */
const note = (patch: Partial<Supplement> = {}): Supplement => ({ id: 'n', employee: '0001', date,
  type: '休息日确认', start: '14:00', end: '18:00', reason: '合成确认', confirmSchedule: true, ...patch })
/** 对给定考勤规则重算同一数据源及对应报表，供口径对照。 */
const calc = (w: AttendanceWorkspace) => calculateWorkbench(source, month, w)
/** 对给定考勤规则重算同一数据源及对应报表，供口径对照。 */
const report = (w = defaultWorkspace()) => makeAttendanceReports(source, calc(w), month, w)

void test('calendar expectation stays 22 per employee and 286 for 13, regardless of manual work/rest', /* 手工工作或休息不得改变日历口径，每人二十二天、十三人共二百八十六天。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note(), note({ id: 'weekend', date: '2026-10-04', employee: '0002', type: '外出', start: '09:00' })]
  const days = calc(w)
  assert.equal(dayCountRows(days, w)[0], 286)
  const reports = report(w)
  assert.ok(reports.dayRows.slice(1, -1).every(/* 核对每名员工的日历应出勤仍为二十二天。 */ (row) => row[3] === 22))
  assert.equal(reports.dayRows.at(-1)![3], 286)
  const sunday = days.find(/* 找到参照员工在指定休息日的结果。 */ (d) => d.employee === '0002' && d.date === '2026-10-04')!
  assert.equal(countDay(sunday, w)[0], 0)
  assert.equal(countDay(sunday, w)[dayCountHeaders.indexOf('因公外出天数')], 1)
  const adjusted = days.find(/* 按员工和日期抽取目标行，避免把其他人的同日记录计入结果。 */ (d) => d.employee === '0001' && d.date === date)!
  assert.equal(countDay(adjusted, w)[0], 1)
  assert.equal(countDay(adjusted, w)[dayCountHeaders.indexOf('休息天数')], 0.5)
})

void test('specific calendar date overrides have priority and stay aligned with the rules summary', /* 核对指定日期覆盖规则优先级，并与规则摘要比对。 */ () => {
  const w = defaultWorkspace()
  w.rules.workDates = ['2026-10-03']
  assert.equal(dayCountRows(calc(w), w)[0], 23 * 13)
  w.rules.restDates = ['2026-10-01', '2026-10-02']
  assert.equal(plannedAttendance(w.rules, month).workDays, 21)
  assert.equal(dayCountRows(calc(w), w)[0], 21 * 13)
  const original = calc(w)
  w.supplements = [note({ type: '年假', start: '09:00' })]
  assert.equal(dayCountRows(calc(w), w)[0], dayCountRows(original, w)[0])
})

void test('changing punch mode or lunch duration does not change calendar expected days', /* 打卡模式和午休时长的修改均不会改变日历应出勤天数。 */ () => {
  for (const four of [false, true]) {
    const w = defaultWorkspace(four)
    w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
    assert.equal(dayCountRows(calc(w), w)[0], 286)
    w.rules.lunch.enabled = false
    assert.equal(dayCountRows(calc(w), w)[0], 286)
  }
})

void test('four sheets have one instructions owner, complete monthly columns, detailed sections and audit history', /* 核对四张表的说明归属、全月日期、明细分区及审计历史。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note()]
  w.journal = [{ at: '2026-10-28T10:00:00.000Z', action: '新增', after: w.supplements[0] }]
  const reports = report(w), book = read(exportTables(reports.reportSheets), { type: 'array' })
  assert.deepEqual(book.SheetNames, ['使用说明', '考勤明细', '工时表', '天数统计'])
  const all = Object.fromEntries(book.SheetNames.map(/* 用工作表名称映射到回读结果，便于逐表比较。 */ (n) => [n, readWorksheet(book, n)]))
  assert.match(JSON.stringify(all['使用说明']), /规则快照.*symbols|规则快照/)
  for (const name of ['考勤明细', '工时表', '天数统计']) {
    assert.equal(all[name][2][0], '工号')
    assert.ok(!JSON.stringify(all[name]).includes('规则快照'))
  }
  assert.equal(all['考勤明细'][2].length, 35)
  assert.equal(all['考勤明细'][2][4], '01\n四')
  assert.equal(all['考勤明细'][2][34], '31\n六')
  assert.equal(all['考勤明细'].length - 3, 26)
  assert.match(JSON.stringify(all['工时表']), /逐日明细.*原始打卡及来源.*补充记录.*补充记录修改历史/)
  assert.match(JSON.stringify(all['工时表']), /2026-10-28T10:00:00.000Z/)
})

void test('exported summary and day values are exact numeric copies, preserving zeros, leading-zero IDs and literal formulas', /* 汇总和逐日数值应精确导出，同时保留零值、前导零工号及字面公式。 */ () => {
  const reports = report(), book = read(exportTables(reports.reportSheets), { type: 'array', cellNF: true })
  const hours = book.Sheets['工时表'], days = book.Sheets['天数统计']
  assert.equal(hours.A4.v, '0001')
  assert.equal(hours.B4.v, '=1+1')
  assert.equal(hours.B4.t, 's')
  assert.equal(hours.B4.f, undefined)
  assert.equal(days.D4.v, 22)
  assert.equal(days.D4.t, 'n')
  assert.equal(days.D4.z, '0.0')
  assert.equal(days.D17.v, 286)
  const lateColumn = reports.hourMetrics.columns.findIndex(/* 找到迟到指标在异常结果中的位置。 */ c => c.key === 'late')
  assert.equal(hours[utils.encode_cell({ r: 3, c: lateColumn })].v, 0.01)
  assert.equal(hours[utils.encode_cell({ r: 3, c: lateColumn })].z, '0.00')
  const data = readWorksheet(book, '工时表')
  const expectedHours = metricMatrix(reports.hourMetrics)[1]
  assert.deepEqual(data[3].slice(0, expectedHours.length), expectedHours)
  assert.ok(data[3].slice(expectedHours.length).every(/* 核对留空的参考或分隔行没有写入值。 */ value => value == null))
  const dayData = readWorksheet(book, '天数统计')
  assert.deepEqual(dayData[3], metricMatrix(reports.dayMetrics)[1])
  assert.equal(dayData[2][4], '说明')
})

void test('XLSX stores styles, section bands, frozen identity columns, filters and repeat print headers', /* 复查工作簿样式、分区、冻结身份列、筛选和重复打印表头。 */ () => {
  const files = unzipSync(exportTables(report().reportSheets))
  const styles = strFromU8(files['xl/styles.xml'])
  assert.match(styles, /FF24456A/)
  assert.match(styles, /formatCode="0.0"/)
  assert.match(styles, /微软雅黑/)
  for (const [index, pane] of [[2, 'E4'], [3, 'D4'], [4, 'D4']] as const) {
    const xml = strFromU8(files['xl/worksheets/sheet' + index + '.xml'])
    assert.match(xml, new RegExp('topLeftCell="' + pane + '"'))
    assert.match(xml, /ySplit="3"/)
    assert.match(xml, /<autoFilter ref="A3:/)
    assert.match(xml, /orientation="landscape"/)
    assert.match(xml, /fitToWidth="1" fitToHeight="0"/)
  }
  assert.match(strFromU8(files['xl/workbook.xml']), /_xlnm.Print_Titles/)
})

void test('formatted report remains a valid local import and formatting is opt-in for other exports', /* 格式化报表仍须可本地导入，其他导出的格式化由调用方决定。 */ () => {
  const reports = report(), bytes = exportTables(reports.reportSheets)
  const book = importWorkbook(bytes, 'synthetic.xlsx')
  assert.equal(readWorksheet(book, '天数统计')[3][3], 22)
  const ordinary = exportTables([{ name: '普通表', rows: [['名称', '数值'], ['=1+1', -12.5]] }])
  const styles = strFromU8(unzipSync(ordinary)['xl/styles.xml'])
  assert.ok(!styles.includes('FF24456A'))
  const normal = read(ordinary, { type: 'array' })
  assert.equal(normal.Sheets['普通表'].A2.f, undefined)
  assert.equal(normal.Sheets['普通表'].B2.v, -12.5)
  assert.deepEqual(utils.sheet_to_json(normal.Sheets['普通表'], { header: 1 }), [['名称', '数值'], ['=1+1', -12.5]])
})
