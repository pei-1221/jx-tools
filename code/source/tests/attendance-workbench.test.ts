import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { read, utils } from 'xlsx'
import {
  createProject,
  versionById,
  bindVersion,
  cleanVersion,
  resultVersion,
} from '../src/domain/project.ts'
import type { DataVersion } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { exportTables, exportWorksheet } from '../src/domain/spreadsheet.ts'
import { readAttendanceSource } from '../src/domain/attendance-workbench/source.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource, Supplement } from '../src/domain/attendance-workbench/types.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { seconds, showTime } from '../src/domain/attendance-workbench/time.ts'
import { saveSupplement, removeSupplement } from '../src/domain/attendance-workbench/records.ts'
import { validateWorkspace } from '../src/domain/attendance-workbench/rules.ts'
const mapping = {
  shape: 'punches' as const,
  employee: -1,
  date: -1,
  stamp: -1,
  arrival: -1,
  departure: -1,
}
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/attendance-blocks.json', import.meta.url), 'utf8')
)
/** 将任意二维输入包装为带来源行号的测试数据版本。 */
const data = (rows: DataVersion['rows']): DataVersion => ({
  id: 'source',
  label: 'source',
  sheetName: 'Sheet1',
  rows,
  sourceRows: rows.slice(1).map(/* 将数据数组索引换算成含表头的工作表行号。 */ (_, i) => i + 2),
  date1904: false,
  kind: 'source',
})
const date = '2026-10-12'
/** 按测试时刻生成保留原卡标识及位置的员工数据源。 */
const source = (times: string[], employee = '001'): AttendanceSource => ({
  layout: 'blocks',
  employees: [{ id: employee, name: '员工', department: '财务' }],
  issues: [],
  occupiedCells: times.length,
  punches: times.map(/* 把各时刻换算为当日秒数，附上员工、日期和唯一源卡标识。 */ (t, i) => ({
    id: String(i),
    employee,
    date,
    seconds: seconds(t),
    cell: 'A' + i,
    raw: t,
  })),
})
/** 用当前工作区重算并取得目标日的考勤结果。 */
const day = (times: string[], w = defaultWorkspace()) =>
  calculateWorkbench(source(times), '2026-10', w).find(/* 提取指定日期的计算结果。 */ (d) => d.date === date)!
const normal = ['09:00', '12:00', '14:00', '18:00']
/** 构造带员工、日期、时段与依据的合成补录记录。 */
const note = (patch: Partial<Supplement> = {}): Supplement => ({
  id: 'n1',
  employee: '001',
  date,
  type: '事假',
  start: '09:00',
  end: '10:00',
  reason: '已核实',
  ...patch,
})

void test('trial layout reads all 13 employee blocks and all 1364 original tokens with exact cell provenance', /* 核对十三名员工、一千三百六十四次打卡和每张卡的原单元格。 */ () => {
  const source = readAttendanceSource(data(fixture), '2026-10', mapping)
  assert.equal(source.employees.length, 13)
  assert.equal(source.punches.length, 1364)
  assert.deepEqual(source.issues, [])
  // Independently enumerate raw text tokens by row/column, not via reader helper.
  const expected: string[] = []
  for (let row = 0; row < fixture.length; row++)
    for (let col = 0; col < fixture[row].length; col++) {
      const raw = String(fixture[row][col] ?? '')
      for (const match of raw.matchAll(/\b(\d{2}):(\d{2})\b/g))
        expected.push(
          `${utils.encode_cell({ r: row, c: col })}|${+match[1] * 3600 + +match[2] * 60}`
        )
    }
  const actual = source.punches.map(/* 组合工作表单元格坐标与打卡秒数，逐张核实溯源。 */ (p) => p.cell.split('!')[1] + '|' + p.seconds)
  assert.deepEqual(actual.sort(), expected.sort())
  assert.equal(source.punches.length, new Set(source.punches.map(/* 核对每次原始打卡获得的唯一标识。 */ (p) => p.id)).size)
})
void test('month must be explicitly valid; day31 data in November produces issues and blocks calculation', /* 月份必须有效，十一月出现三十一日数据时须阻断计算并提示。 */ () => {
  assert.throws(/* 未提供月份时不能解读区块表。 */ () => readAttendanceSource(data(fixture), '', mapping), /年月/)
  const s = readAttendanceSource(data(fixture), '2026-11', mapping)
  assert.equal(s.issues.length, 30)
  assert.throws(/* 所选月份包含无效日号时禁止继续计算。 */ () => calculateWorkbench(s, '2026-11', defaultWorkspace()), /导入存在/)
})
void test('malformed cells are not partially read and conflicting employee IDs are rejected', /* 包含错误的单元格不得部分读取，工号身份冲突须拒绝。 */ () => {
  const rows = [
    ['工号：', 'A', '姓名：', '甲'],
    [1, 2],
    ['09:00\n25:01', null],
    ['工号：', 'A', '姓名：', '乙'],
    [1, 2],
    ['12:00', null],
  ]
  const s = readAttendanceSource(data(rows), '2026-10', mapping)
  assert.equal(s.issues.length, 2)
  assert.equal(s.punches.length, 1)
})
void test('all repeat presses are retained; four nodes are selected by configured windows and inclusive gap', /* 保留所有重复打卡，节点按窗口和包含边界的时间间隔筛选。 */ () => {
  const times = ['09:01', '08:42', '12:00', '12:03', '12:10', '12:15', '18:00', '18:12', '18:12']
  const d = day(times)
  assert.equal(d.punches.length, 9)
  assert.equal(d.unused.length, 5)
  assert.deepEqual(
    d.selected.map(/* 将可用节点转换为显示时刻，空节点保持空值。 */ (p) => p && showTime(p.seconds)),
    ['08:42:00', '12:00:00', '12:10:00', '18:12:00']
  )
  assert.equal(d.workedSeconds, 7 * 3600)
  assert.equal(d.pending, false)
})
void test('noon anchor is first card, not scheduled noon; first card at inclusive gap is used', /* 午间间隔从实际首卡起算，恰好达到阈值时选取第一张卡。 */ () => {
  const d = day(['08:30', '12:02', '12:05', '12:11', '12:13', '18:20'])
  assert.equal(showTime(d.selected[2]!.seconds), '12:13:00')
})
void test('noon cannot steal evening card; complete morning segment survives missing afternoon', /* 午间配对不可占用晚间打卡，下午缺卡仍保留上午已证实的时段。 */ () => {
  const missingBoth = day(['08:30', '18:30'])
  assert.equal(missingBoth.selected[1], null)
  assert.equal(missingBoth.selected[2], null)
  assert.equal(showTime(missingBoth.selected[3]!.seconds), '18:30:00')
  assert.equal(missingBoth.workedSeconds, 0)
  const partial = day(['09:00', '12:00', '12:03', '18:00'])
  assert.equal(partial.workedSeconds, 3 * 3600)
  assert.equal(partial.pending, true)
})
void test('only a single punch cannot fill two nodes or generate worked hours', /* 单张卡不能同时填两个节点，也不能生成已工作时长。 */ () => {
  const d = day(['12:00'])
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.pending, true)
  const w = defaultWorkspace(false)
  w.rules.points[0].to = '14:00'
  w.rules.points[3].from = '12:00'
  const conflict = day(['13:00'], w)
  assert.equal(conflict.workedSeconds, 0)
  assert.ok(conflict.issues.some(/* 查找午间或跨时段选卡问题的冲突提示。 */ (x) => x.includes('冲突')))
})
void test('no-card workers remain on every month day, not automatically absent', /* 无打卡员工仍保留全月日期，不自动登记旷工。 */ () => {
  const d = day([])
  assert.equal(d.pending, true)
  assert.ok(d.statuses.includes('缺卡'))
  assert.ok(!d.statuses.includes('旷工'))
  assert.equal(calculateWorkbench(source([]), '2026-10', defaultWorkspace()).length, 31)
})
void test('rest day with cards needs manual audit and is not automatically worked or overtime', /* 休息日打卡应待人工核对，不能自动算出勤或加班。 */ () => {
  const w = defaultWorkspace()
  w.rules.restDates = [date]
  let d = day(normal, w)
  assert.equal(d.rest, true)
  assert.equal(d.pending, true)
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.overtimeSeconds, 0)
  w.supplements = [note({ type: '休息日确认', start: '00:00', end: '23:59:59' })]
  d = day(normal, w)
  assert.equal(d.pending, false)
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.overtimeSeconds, 0)
})
void test('grace changes status only; after threshold scheduled and excess minutes are selectable independently', /* 宽限影响状态，超限后分别验证按应打时间或超出部分计时。 */ () => {
  const w = defaultWorkspace()
  w.rules.graceMinutes = 5
  let d = day(['09:03', '12:00', '14:00', '18:00'], w)
  assert.equal(d.lateSeconds, 0)
  assert.equal(d.workedSeconds, 7 * 3600 - 180)
  d = day(['09:08', '12:00', '14:00', '17:52'], w)
  assert.equal(d.lateSeconds, 480)
  assert.equal(d.earlySeconds, 480)
  w.rules.lateMode = 'excess'
  d = day(['09:08', '12:00', '14:00', '17:52'], w)
  assert.equal(d.lateSeconds, 180)
  assert.equal(d.earlySeconds, 480)
})
void test('all-day and partial leave retain original expected hours and do not inflate worked hours', /* 全天及部分请假保留原应出勤，不虚增实际工作时间。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ start: '09:00', end: '11:00' })]
  let d = day(['11:00', '12:00', '14:00', '18:00'], w)
  assert.equal(d.expectedSeconds, 7 * 3600)
  assert.equal(d.leaveSeconds, 2 * 3600)
  assert.equal(d.workedSeconds, 5 * 3600)
  assert.equal(d.lateSeconds, 0)
  assert.equal(d.pending, false)
  w.supplements = [note({ start: '00:00', end: '23:59:59' })]
  d = day([], w)
  assert.equal(d.leaveSeconds, 7 * 3600)
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.pending, false)
})
void test('a fully excused morning does not consume the only afternoon arrival card', /* 上午整段获准请假后，下午唯一到岗卡须归下午。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ start: '09:00', end: '12:00' })]
  const d = day(['13:55', '18:00'], w)
  assert.equal(d.selected[1], null)
  assert.equal(showTime(d.selected[2]!.seconds), '13:55:00')
  assert.equal(d.workedSeconds, 4 * 3600)
  assert.equal(d.pending, false)
})
void test('interior leave is deducted once and does not excuse unrelated missing punches', /* 班中请假仅扣一次，不豁免其他缺卡。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ start: '10:00', end: '11:00' })]
  const d = day(normal, w)
  assert.equal(d.workedSeconds, 6 * 3600)
  assert.equal(d.leaveSeconds, 3600)
  assert.equal(day(['09:00', '14:00', '18:00'], w).pending, true)
})
void test('supplement edits and deletes preserve history, reject overlaps, and change computed results', /* 新增、编辑、删除补录应留历史、拒绝重叠并据实重算。 */ () => {
  let w = defaultWorkspace()
  const s = source(['09:00', '12:00', '18:00'])
  w = saveSupplement(
    w,
    note({ type: '补卡', start: '14:00', end: '14:00' }),
    s.employees,
    '2026-10'
  )
  assert.equal(calculateWorkbench(s, '2026-10', w).find(/* 提取指定日期的计算结果。 */ (d) => d.date === date)!.pending, false)
  w = saveSupplement(
    w,
    { ...w.supplements[0], start: '14:08', end: '14:08' },
    s.employees,
    '2026-10'
  )
  assert.equal(w.journal.length, 2)
  assert.equal(w.journal[1].before!.start, '14:00')
  assert.throws(/* 删除补录未填写依据时拒绝处理。 */ () => removeSupplement(w, 'n1', ''), /原因/)
  w = removeSupplement(w, 'n1', '原补卡有误')
  assert.equal(w.journal.length, 3)
  assert.equal(w.supplements.length, 0)
  w = saveSupplement(w, note(), s.employees, '2026-10')
  assert.throws(
    /** 新补录与已有记录时段重叠时拒绝保存。 */
    () =>
      saveSupplement(w, note({ id: 'n2', start: '09:30', end: '10:30' }), s.employees, '2026-10'),
    /重叠/
  )
  assert.throws(
    /** 补录人员不在当前数据中时拒绝保存。 */
    () => saveSupplement(w, note({ id: 'n3', employee: 'missing' }), s.employees, '2026-10'),
    /员工/
  )
})
void test('overtime requires manual registration and actual bracketing evidence, separate from shift hours', /* 加班需手工登记和真实起止卡，与班次内工时分开核算。 */ () => {
  const w = defaultWorkspace()
  let d = day([...normal, '20:00', '22:00'], w)
  assert.equal(d.workedSeconds, 7 * 3600)
  assert.equal(d.overtimeSeconds, 0)
  w.supplements = [note({ type: '加班', start: '20:00', end: '22:00' })]
  d = day([...normal, '20:00', '22:00'], w)
  assert.equal(d.overtimeSeconds, 2 * 3600)
  assert.equal(d.workedSeconds, 7 * 3600)
  d = day(normal, w)
  assert.equal(d.overtimeSeconds, 0)
  assert.equal(d.pending, true)
})
void test('XLSX worksheets include existing symbols, provenance, rules, unresolved status and record history', /* 逐表检查符号、来源、规则、待核对标记及补录历史。 */ () => {
  const s = source(['09:00', '12:00', '12:03', '18:00']),
    w = defaultWorkspace(),
    results = calculateWorkbench(s, '2026-10', w)
  w.symbols.正常 = '√'
  const reports = makeAttendanceReports(s, results, '2026-10', w)
  assert.equal(reports.draft, true)
  const wb = read(exportTables(reports.reportSheets), { type: 'array' })
  assert.deepEqual(wb.SheetNames, ['使用说明', '考勤明细', '工时表', '天数统计'])
  const rows = utils.sheet_to_json(wb.Sheets['工时表'], { header: 1 })
  const text = JSON.stringify(rows)
  assert.ok(text.includes('仍有待核对事项'))
  assert.ok(JSON.stringify(utils.sheet_to_json(wb.Sheets['使用说明'], { header: 1 })).includes('规则快照'))
  assert.ok(text.includes('A0'))
  assert.ok(text.includes('补充记录修改历史'))
  assert.ok(
    JSON.stringify(utils.sheet_to_json(wb.Sheets['使用说明'], { header: 1 })).includes('√ = 正常')
  )
  assert.equal(reports.summaryRows[1][4], 3)
  assert.equal(reports.summaryRows.at(-1)![4], 3)
})
void test('seconds accumulate before rounding monthly hours; duplicate presses never double hours', /* 先累加秒数再折算月工时，重复打卡不能重复计时。 */ () => {
  const s = source(['09:00:01', '12:00', '14:00', '18:00'])
  s.punches.push(...s.punches.map(/* 复制打卡并赋予不同标识，检查重复时刻不会使工时加倍。 */ (p) => ({ ...p, id: p.id + 'copy' })))
  const w = defaultWorkspace(),
    results = calculateWorkbench(s, '2026-10', w)
  assert.equal(results.find(/* 提取指定日期的计算结果。 */ (d) => d.date === date)!.workedSeconds, 7 * 3600 - 1)
  const reports = makeAttendanceReports(s, results, '2026-10', w)
  assert.equal(reports.summaryRows[1][4], 7)
})
void test('plain/encrypted project roundtrip preserves rules, symbols, supplements, journal and results', /* 普通及加密项目往返后规则、符号、补录、日志及结果须一致。 */ async () => {
  const bytes = exportWorksheet(fixture, 'Sheet1')
  let p = createProject(bytes, 'trial.xlsx', 'attendance'),
    w = defaultWorkspace()
  const original = versionById(p, p.modules.attendance.inputId),
    s = readAttendanceSource(original, '2026-10', mapping)
  w = saveSupplement(w, { ...note(), employee: s.employees[0].id }, s.employees, '2026-10')
  const reports = makeAttendanceReports(s, calculateWorkbench(s, '2026-10', w), '2026-10', w)
  const detail = resultVersion(
    original,
    'attendance-detail',
    reports.detailRows,
    'attendance',
    w,
    '验收'
  )
  const summary = resultVersion(
    original,
    'attendance-summary',
    reports.summaryRows,
    'attendance',
    w,
    '验收'
  )
  p = {
    ...p,
    versions: [...p.versions, detail, summary],
    modules: {
      ...p.modules,
      attendance: {
        ...p.modules.attendance,
        workbench: w,
        calculated: true,
        detailId: detail.id,
        summaryId: summary.id,
        config: { ...p.modules.attendance.config, month: '2026-10' },
      },
    },
  }
  for (const password of [undefined, 'test-password'])
    assert.deepEqual(await unpackProject(await packProject(p, password), password), p)
  const cleaned = cleanVersion(original, { trimColumn: -1, deduplicate: false }, [], '保留考勤记录')
  p = { ...p, versions: [...p.versions, cleaned] }
  const bound = bindVersion(p, 'attendance', cleaned.id)
  assert.deepEqual(bound.modules.attendance.workbench, w)
  assert.equal(bound.modules.attendance.calculated, false)
})
void test('unsupported windows, malformed workspace and invalid symbol settings are rejected', /* 拒绝不支持的窗口、工作区结构和非法符号设置。 */ () => {
  const w = defaultWorkspace()
  w.rules.noonTo = '19:00'
  assert.throws(/* 用不受支持的规则配置执行考勤计算。 */ () => day(normal, w), /中午窗口/)
  const malformed = defaultWorkspace()
  malformed.symbols.正常 = ''
  assert.throws(/* 验证异常工作区结构无法进入计算。 */ () => validateWorkspace(malformed), /符号/)
  assert.throws(
    /** 日号超出月份范围的补录不得进入考勤计算。 */
    () => day(normal, { ...defaultWorkspace(), supplements: [note({ date: '2026-10-32' })] }),
    /日期/
  )
})
void test('leave covering morning end frees the afternoon card; partially absent day retains verified work', /* 上午末段请假后释放下午打卡，保留部分缺勤当天已证实工时。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ start: '11:00', end: '12:00' })]
  const d = day(['09:00', '13:55', '18:00'], w)
  assert.equal(d.selected[1], null)
  assert.equal(showTime(d.selected[2]!.seconds), '13:55:00')
  assert.equal(d.workedSeconds, 6 * 3600)
  assert.equal(d.leaveSeconds, 3600)
  assert.equal(d.pending, false)
})
void test('changing the shared midday window does not depend on hidden legacy per-node windows', /* 统一午间窗口的调整不依赖隐藏的旧节点窗口。 */ () => {
  const w = defaultWorkspace()
  w.rules.points[2].scheduled = '15:00'
  w.rules.noonTo = '15:30'
  const d = day(['09:00', '12:00', '14:45', '18:00'], w)
  assert.equal(d.pending, false)
  assert.equal(d.workedSeconds, 6 * 3600)
})
void test('other-month supplements are retained in project but do not affect the current month', /* 保留其他月份补录，但不得影响当前月份结果。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ date: '2026-09-12', employee: 'old-month-worker' })]
  const d = day(normal, w)
  assert.equal(d.pending, false)
  assert.equal(d.workedSeconds, 7 * 3600)
  assert.throws(
    /** 禁止将其他月份的补录写入当前月份。 */
    () => saveSupplement(w, note({ date: '2026-09-12' }), source(normal).employees, '2026-10'),
    /月份/
  )
})
