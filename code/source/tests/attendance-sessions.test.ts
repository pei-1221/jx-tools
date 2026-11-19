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
/** 重算给定打卡和规则，提取目标日期的分段结果。 */
function run(times: string[], configure?: (w: AttendanceWorkspace) => void) {
  const source: AttendanceSource = {
    layout: 'blocks',
    employees: [{ id: 'A', name: 'A', department: '' }],
    issues: [],
    occupiedCells: 1,
    punches: times.map(/* 把各时刻换算为当日秒数，附上员工、日期和唯一源卡标识。 */ (time, i) => ({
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
  const day = days.find(/* 提取指定日期的计算结果。 */ (d) => d.date === date)!
  return {
    source,
    workspace,
    days,
    day,
    reports: makeAttendanceReports(source, days, '2026-10', workspace),
  }
}
/** 构造带员工、日期、时段与依据的合成补录记录。 */
const note = (
  type: Supplement['type'],
  start: string,
  end: string,
  id = 'n'
): Supplement => ({ id, employee: 'A', date, type, start, end, reason: '核实' })
void test('four nodes remain attached to their own sessions; repeated presses cannot cross-pair into evening', /* 四个节点各归所属时段，重复打卡不可跨配到傍晚。 */ () => {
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
    day.sessions.map(/* 提取各时段已选卡的秒数，缺卡位置仍保留为空。 */ (s) => s.selected.map(/* 提取各时段已选卡的秒数，缺卡位置仍保留为空。 */ (p) => p?.seconds)),
    [
      [seconds('09:00'), seconds('12:00')],
      [seconds('12:10'), seconds('18:02')],
    ]
  )
  assert.deepEqual(
    day.sessions.map(/* 提取各时段的打卡工时，供与全天合计对照。 */ (s) => s.workedSeconds),
    [10800, 14400]
  )
  assert.equal(day.punches.length, 8)
  const missing = run(['09:00', '12:00', '12:03', '18:00']).day
  assert.equal(missing.sessions[0].pending, false)
  assert.equal(missing.sessions[1].pending, true)
  assert.equal(missing.workedSeconds, 10800)
})
void test('morning leave and afternoon attendance, and partial leave, do not become full-day labels', /* 上午请假下午到岗和部分请假都不能套用全天状态。 */ () => {
  const { day, workspace, reports } = run(['14:00', '18:00'], /* 将上午登记为年假，检查分段核算。 */ (w) => {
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
  const partial = run(['10:00', '12:00', '14:00', '18:00'], /* 登记上午首小时事假，覆盖非整段请假情景。 */ (w) => {
    w.supplements = [note('事假', '09:00', '10:00')]
  }).day
  assert.equal(sessionSymbol(partial.sessions[0], workspace.symbols), '事*')
  assert.match(sessionStatusText(partial.sessions[0]), /部分时段/)
  assert.equal(partial.sessions[0].workedSeconds, 7200)
})
void test('per-session seconds sum exactly to original daily totals including mixed leave and business', /* 逐时段秒数加总须与当天总数相等，含混合请假和外出。 */ () => {
  const { days } = run(['09:08:23', '12:00', '14:00', '17:46:21'], /* 同日分时登记外出及年假，检验不同分类的分段合计。 */ (w) => {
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
        day.sessions.reduce(/* 将同一指标按时段累加，核对当天总值。 */ (s, p) => s + p[key], 0),
        day[key],
        day.date + ' ' + key
      )
})
void test('both missing sessions count as one pending day and use pending rather than zero in compact view', /* 两段都缺卡只记一个待核对日，紧凑视图须区分待核对和零。 */ () => {
  const { day, reports, days } = run([])
  assert.ok(day.sessions.every(/* 验证两个缺卡时段都处于待核对状态。 */ (s) => s.pending))
  assert.equal(reports.summaryRows[1][10], 22)
  const rows = compactDailyHours(reports.detailRows, days),
    row = rows.find(/* 按日期定位紧凑报表中的当天记录。 */ (r) => r[0] === date)!
  assert.equal(row[2], '待核对')
  assert.equal(row[4], '待核对')
  assert.equal(row[7], '0 *')
})
void test('rest and manual rest confirmation retain session review; no automatic work or overtime', /* 休息及手工确认休息时保留分段审核，不自动计出勤或加班。 */ () => {
  const { day } = run(['09:00', '12:00', '14:00', '18:00'], /* 将测试日期显式覆盖为休息日。 */ (w) => {
    w.rules.restDates = [date]
  })
  assert.ok(day.sessions.every(/* 检查休息日有卡时各时段仍保留休息及待核对。 */ (s) => s.pending && s.statuses.includes('休息')))
  assert.equal(day.workedSeconds, 0)
  const reviewed = run(['09:00', '12:00'], /* 配置休息日并登记已确认的全天休息。 */ (w) => {
    w.rules.restDates = [date]
    w.supplements = [note('休息日确认', '00:00', '23:59:59')]
  }).day
  assert.ok(reviewed.sessions.every(/* 确认休息后各时段不再显示待核对。 */ (s) => !s.pending))
  assert.equal(reviewed.recognizedSeconds, 0)
})
void test('two-punch rules remain a single whole-day session and export one row per employee', /* 两卡制按单个全天时段处理，导出每名员工一行。 */ () => {
  const { day, reports, days } = run(['09:00', '18:00'], /* 切换为两卡，以核对全天只有一个时段。 */ (w) => {
    w.rules.mode = 'two'
  })
  assert.equal(day.sessions.length, 1)
  assert.equal(day.sessions[0].label, '全天')
  assert.equal(day.workedSeconds, 9 * 3600)
  assert.equal(reports.monthlyRows.length, 2)
  assert.equal(reports.monthlyRows[1][3], '全天')
  assert.equal(compactDailyHours(reports.detailRows, days)[0].length, 6)
})

void test('XLSX monthly sheet has paired rows, frozen-identity merges and literal session values', /* 检查月表成对行、冻结身份列合并及分段单元格值。 */ async () => {
  const { read, utils } = await import('xlsx')
  const { exportTables } = await import('../src/domain/spreadsheet.ts')
  const { reports } = run(['14:00', '18:00'], /* 将上午登记为年假，检查分段核算。 */ (w) => {
    w.supplements = [note('年假', '09:00', '12:00')]
  })
  const book = read(exportTables(reports.reportSheets), { type: 'array' })
  const rows = utils.sheet_to_json<(string | number)[]>(
    book.Sheets['考勤明细'],
    { header: 1 }
  )
  const header = rows.findIndex(/* 按工号及分段列名定位导出的实际表头。 */ (r) => r[0] === '工号' && r[3] === '时段')
  assert.equal(rows.length - header - 1, 2)
  assert.equal(rows[header + 1][3], '上午')
  assert.equal(rows[header + 2][3], '下午')
  const col = rows[header].findIndex(/* 从换行显示的日期标题定位目标日列。 */ (v) => String(v).startsWith(date.slice(-2) + '\n'))
  assert.equal(rows[header + 1][col], '年')
  assert.equal(rows[header + 2][col], '✓')
  assert.deepEqual(
    book.Sheets['考勤明细']['!merges']!.filter(/* 去掉标题区的合并单元格，只比较数据区合并范围。 */ (m) => m.s.r > 0),
    [0, 1, 2].map(/* 按身份列生成应横跨该员工两条分段行的合并范围。 */ (c) => ({ s: { r: header + 1, c }, e: { r: header + 2, c } }))
  )
  const detailHeader = reports.detailRows[0]
  assert.ok(detailHeader.includes('上午状态'))
  assert.ok(detailHeader.includes('下午待核对'))
})
