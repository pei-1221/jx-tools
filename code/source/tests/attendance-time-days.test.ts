import test from 'node:test'
import assert from 'node:assert/strict'
import { read, utils, write } from 'xlsx'
import { strFromU8, unzipSync } from 'fflate'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource, Supplement, AttendanceWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import { countDay, dayCountHeaders } from '../src/domain/attendance-workbench/day-counts.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { saveSupplement, removeSupplement } from '../src/domain/attendance-workbench/records.ts'
import { validateWorkspace } from '../src/domain/attendance-workbench/rules.ts'
import { bulkTemplate, inspectBulk, applyBulk, bulkErrorTables } from '../src/domain/attendance-bulk.ts'
import { exportTables, exportWorksheet } from '../src/domain/spreadsheet.ts'
import { createProject } from '../src/domain/project.ts'
import { upgradeReviewState } from '../src/domain/review-state.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'

const month = '2026-11', saturday = '2026-11-07', monday = '2026-11-09'
const members = [{ id: '001', name: '示例甲', department: '测试' }, { id: '002', name: '示例乙', department: '测试' }]
/** 为指定日期构造四张真实打卡及可核对来源。 */
function source(date = saturday, times = ['09:00', '12:00', '14:00', '18:00']): AttendanceSource {
  return { layout: 'mapped', employees: members, issues: [], occupiedCells: times.length,
    punches: times.map(/* 把各时刻换算为当日秒数，附上员工、日期和唯一源卡标识。 */ (time, i) => ({ id: 'p' + i, employee: '001', date, seconds: seconds(time), cell: 'A' + (i + 2), raw: time })) }
}
/** 构造带员工、日期、时段与依据的合成补录记录。 */
function note(patch: Partial<Supplement> = {}): Supplement {
  return { id: 'note', employee: '001', date: saturday, type: '休息日确认',
    start: '09:00', end: '18:00', reason: '合成核实', confirmSchedule: true, ...patch }
}
/** 用当前工作区重算并取得目标日的考勤结果。 */
function day(w: AttendanceWorkspace, s = source(), date = saturday) {
  return calculateWorkbench(s, month, w).find(/* 按员工和日期抽取目标行，避免把其他人的同日记录计入结果。 */ (d) => d.employee === '001' && d.date === date)!
}
/** 将当天数分类按中文表头配对，便于人工口径对照。 */
function units(w: AttendanceWorkspace, s = source(), date = saturday) {
  return Object.fromEntries(dayCountHeaders.map(/* 将每个天数表头和同位置的计算值配对。 */ (header, i) => [header, countDay(day(w, s, date), w)[i]]))
}
const binding = { projectId: 'synthetic-project', inputId: 'synthetic-input', month }
/** 用新旧模板格式写入指定登记行，并读取实际生成的包。 */
async function templateRows(rows: (string | number)[][], legacy = false, w = defaultWorkspace()) {
  const tables = await bulkTemplate(binding, source(), [], w)
  if (legacy) {
    tables[1].rows[0][1] = '1'
    tables[1].rows[9] = tables[1].rows[9].filter(/* 旧版模板去掉两列新版参考信息。 */ (_, i) => i !== 3 && i !== 4)
  }
  tables[1].rows = [...tables[1].rows.slice(0, 10), ...rows]
  return exportTables(tables)
}
/** 构造带可疑参考文本的登记行，检验预览会重新计算。 */
const entry = (type = '排休', start = '09:00', end = '18:00', reason = '已核实') =>
  ['001', '示例甲', saturday, '伪造参考，不应作为计算依据', '伪造打卡', type, start, end, reason]

void test('scheduled rest confirmation clears both markers and preserves punches, other employee and rules', /* 排班日确认休息应清除对应标记，同时保留原卡、他人记录及规则。 */ () => {
  const w = defaultWorkspace(), s = source(), before = structuredClone({ w, s })
  const old = calculateWorkbench(s, month, w)
  const next = saveSupplement(w, note(), members, month)
  const results = calculateWorkbench(s, month, next), target = day(next, s)
  assert.equal(target.pending, false)
  assert.ok(target.sessions.every(/* 核实确认休息后所有时段已解除待核对。 */ (session) => !session.pending))
  assert.equal(target.expectedSeconds, 0)
  assert.equal(target.workedSeconds, 0)
  assert.deepEqual(target.punches, old.find(/* 按员工和日期抽取目标行，避免把其他人的同日记录计入结果。 */ (d) => d.employee === '001' && d.date === saturday)!.punches)
  assert.deepEqual(results.filter(/* 保留参照员工的全月记录，检查目标员工改动是否外溢。 */ (d) => d.employee === '002'), old.filter(/* 保留参照员工的全月记录，检查目标员工改动是否外溢。 */ (d) => d.employee === '002'))
  assert.deepEqual({ w, s }, before)
  assert.deepEqual(next.rules, w.rules)
  assert.equal(day(removeSupplement(next, 'note', '撤回审核')).pending, true)
})

void test('half-day rest confirmation resolves only the covered half', /* 半天休息确认只解决它覆盖的时段。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ end: '12:00' })]
  const result = day(w)
  assert.equal(result.sessions[0].pending, false)
  assert.equal(result.sessions[1].pending, true)
  assert.equal(result.pending, true)
})

void test('new weekend annual leave activates only its intersecting half for that employee', /* 周末年假只激活该员工与记录相交的半天。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ type: '年假', end: '12:00' })]
  const result = day(w)
  assert.equal(result.expectedSeconds, 3 * 3600)
  assert.equal(result.leaveSeconds, 3 * 3600)
  assert.equal(result.sessions[0].pending, false)
  assert.equal(result.sessions[1].expectedSeconds, 0)
  assert.equal(result.sessions[1].pending, true)
  assert.equal(units(w)['年假天数'], 0.5)
  assert.equal(units(w)['休息天数'], 0.5)
  const legacy = structuredClone(w)
  delete legacy.supplements[0].confirmSchedule
  assert.equal(day(legacy).leaveSeconds, 0)
  assert.ok(day(legacy).issues.some(/* 检查仅登记而未确认时仍提示休息日登记休假。 */ (issue) => issue.includes('休息日登记休假')))
})

void test('whole-day business is counted once within attendance and does not duplicate worked hours', /* 全天外出只计一次出勤，不能叠加同段实际打卡工时。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ type: '外出' })]
  const result = day(w)
  assert.equal(result.pending, false)
  assert.equal(result.workedSeconds, 0)
  assert.equal(result.businessSeconds, 7 * 3600)
  assert.equal(result.recognizedSeconds, 7 * 3600)
  assert.equal(units(w)['出勤天数'], 1)
  assert.equal(units(w)['因公外出天数'], 1)
  assert.equal(units(w)['休假合计天数'], 0)
})

void test('partial-hour leave retains exact hours and marks only the mixed half unresolved', /* 按小时的部分请假应保留精确时长，仅混合半天进入待核对。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ date: monday, type: '事假', start: '10:00', end: '11:00' })]
  const s = source(monday), result = day(w, s, monday)
  assert.equal(result.leaveSeconds, 3600)
  assert.equal(result.workedSeconds, 6 * 3600)
  assert.equal(result.sessions[0].pending, true)
  assert.equal(result.sessions[1].pending, false)
  assert.equal(units(w, s, monday)['出勤天数'], 0.5)
  assert.equal(units(w, s, monday)['事假天数'], 0)
  assert.equal(units(w, s, monday)['待确认半天数'], 1)
  assert.equal(makeAttendanceReports(s, calculateWorkbench(s, month, w), month, w).draft, true)
})

void test('adjacent same-type intervals combine to one half; mixed leave types do not receive forced day allocation', /* 相邻同假种可合为半天，不同假种不得强分天数。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [
    note({ date: monday, type: '年假', start: '09:00', end: '10:00' }),
    note({ id: 'other', date: monday, type: '年假', start: '10:00', end: '12:00' }),
  ]
  assert.equal(units(w, source(monday), monday)['年假天数'], 0.5)
  w.supplements[1].type = '事假'
  assert.equal(units(w, source(monday), monday)['待确认半天数'], 1)
  assert.equal(units(w, source(monday), monday)['年假天数'], 0)
})

void test('two-punch shifts use midpoint halves, retaining original total hours', /* 两卡制用中点划分上午下午，保持原总工时。 */ () => {
  const w = defaultWorkspace(false)
  w.supplements = [note({ date: monday, type: '年假', end: '13:30' })]
  const result = day(w, source(monday, ['18:00']), monday)
  assert.equal(result.leaveSeconds, 4.5 * 3600)
  assert.equal(result.workedSeconds, 4.5 * 3600)
  assert.equal(units(w, source(monday, ['18:00']), monday)['年假天数'], 0.5)
  assert.equal(units(w, source(monday, ['18:00']), monday)['出勤天数'], 0.5)
})

void test('rest confirmations cannot overlap newly confirmed leave and invalid confirmation markers are rejected', /* 拒绝休息确认与新确认休假的重叠，以及非法确认标记。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ type: '年假' })]
  assert.throws(/* 已确认休假与休息登记重叠时拒绝保存。 */ () => saveSupplement(w, note({ id: 'rest' }), members, month), /重叠/)
  const bad = structuredClone(w) as unknown as { supplements: { confirmSchedule: unknown }[] }
  bad.supplements[0].confirmSchedule = 'true'
  assert.throws(/* 提交结构异常的工作区，检查读入校验。 */ () => validateWorkspace(bad), /结构/)
})

void test('XLSX template contains independent examples, frozen identity columns, grey reference cells and real list validation', /* 检查模板示例、冻结身份列、灰色参考单元格和真实下拉校验。 */ async () => {
  const w = defaultWorkspace(), tables = await bulkTemplate(binding, source(), calculateWorkbench(source(), month, w), w)
  assert.deepEqual(tables.map(/* 读取实际导出的工作表名称，核对模板结构。 */ (table) => table.name), ['异常清单', '补充模板', '填写示范'])
  assert.ok(tables[1].rows[10][3])
  const files = unzipSync(exportTables(tables))
  const xml = strFromU8(files['xl/worksheets/sheet2.xml'])
  assert.match(xml, /dataValidation type="list"/)
  assert.match(xml, /sqref="F11:F2010"/)
  assert.match(xml, /排休/)
  assert.doesNotMatch(xml, /确认休息|休息日确认/)
  assert.match(xml, /xSplit="3" ySplit="10"/)
  assert.match(xml, /<row r="1" hidden="1"/)
  assert.match(xml, /<c r="A11"[^>]*s="/)
  assert.match(xml, /<c r="F10"[^>]*>/)
  assert.match(strFromU8(files['xl/workbook.xml']), /activeTab="1"/)
  assert.match(xml, /activeCell="F11" sqref="F11"/)
  assert.match(xml, /mergeCell ref="A9:E9"/)
  assert.match(xml, /mergeCell ref="F9:I9"/)
  assert.match(xml, /<row r="9" ht=/)
  assert.match(xml, /待核对记录/)
  assert.match(xml, /先选类型，再填时间和依据/)
  assert.notEqual(/<c r="E11"[^>]* s="(\d+)"/.exec(xml)?.[1], /<c r="F11"[^>]* s="(\d+)"/.exec(xml)?.[1])
})

void test('V2 bulk confirmation recalculates actual problems and requires explicit apply', /* 新版批量预览须重算当前问题，只有显式应用后才写入。 */ async () => {
  const w = defaultWorkspace(), before = structuredClone(w)
  const bytes = await templateRows([entry()])
  const preview = await inspectBulk(bytes, 'template.xlsx', binding, source(), w)
  assert.equal(preview.rows[0].status, '通过')
  assert.match(preview.rows[0].currentProblem!, /休息日有打卡/)
  assert.ok(!preview.rows[0].raw.includes('伪造打卡'))
  assert.equal(preview.rows[0].note!.confirmSchedule, true)
  assert.deepEqual(w, before)
  const next = applyBulk(preview, w, source(), false)
  assert.equal(day(next).pending, false)
  for (const alias of ['排休', '确认休息', '休息日确认']) {
    const repeated = await inspectBulk(await templateRows([entry(alias)]), 'template.xlsx', binding, source(), next)
    assert.equal(repeated.rows[0].raw[5], '排休')
    assert.equal(repeated.rows[0].note!.type, '休息日确认')
    assert.equal(repeated.rows[0].status, '重复')
  }
})

void test('old V1 templates remain readable without silently changing their historical schedule semantics', /* 旧版模板可读，并沿用其历史排班口径。 */ async () => {
  const w = defaultWorkspace()
  const bytes = await templateRows([['001', '示例甲', saturday, '年假', '09:00', '12:00', '旧表']], true)
  const preview = await inspectBulk(bytes, 'old.xlsx', binding, source(), w)
  assert.equal(preview.rows[0].status, '通过')
  assert.equal(preview.rows[0].note!.confirmSchedule, undefined)
  assert.equal(day(applyBulk(preview, w, source(), false)).leaveSeconds, 0)
})

void test('V2 paste bypassing list validation, formulas, missing reasons and conflicting actions are rejected without partial writes', /* 粘贴非法值、公式、缺理由或冲突动作时应拒绝且不部分写入。 */ async () => {
  const w = defaultWorkspace(), rows = [entry('错误类型'), entry('补卡', '09:00', '09:00', '')]
  const bytes = await templateRows(rows)
  const preview = await inspectBulk(bytes, 'bad.xlsx', binding, source(), w)
  assert.deepEqual(preview.rows.map(/* 提取每行预览状态，按原行顺序核对通过、重复和错误。 */ (row) => row.status), ['错误', '错误'])
  assert.throws(/* 含错误行时禁止直接保存整份预览。 */ () => applyBulk(preview, w, source(), false), /存在错误/)
  const book = read(await templateRows([entry()]), { type: 'array' })
  book.Sheets['补充模板'].F11.f = '"确认休息"'
  const formula = await inspectBulk(new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' })), 'formula.xlsx', binding, source(), w)
  assert.equal(formula.rows[0].status, '错误')
  const conflict = await inspectBulk(await templateRows([entry(), entry('年假')]), 'conflict.xlsx', binding, source(), w)
  assert.ok(conflict.rows.every(/* 确认当前样例中的每条登记都标为错误。 */ (row) => row.status === '错误'))
  const fixedTables = bulkErrorTables(preview)
  assert.ok(fixedTables[1].template)
  assert.match(strFromU8(unzipSync(exportTables(fixedTables))['xl/worksheets/sheet2.xml']), /dataValidation/)
})

void test('confirmation and half-day counts survive plain and encrypted V4 backup with source bytes unchanged', /* 普通及加密备份恢复半天计数与确认记录，原始字节须一致。 */ async () => {
  const bytes = exportWorksheet([['工号', '时间'], ['001', '2026-11-07 09:00']], '来源')
  const project = await upgradeReviewState(createProject(bytes, '合成.xlsx', 'attendance'), false)
  const w = defaultWorkspace()
  w.supplements = [note()]
  project.modules.attendance.workbench = w
  project.modules.attendance.config.month = month
  for (const password of [undefined, 'synthetic-test-password']) {
    const restored = await unpackProject(await packProject(project, password), password)
    assert.equal(restored.version, 4)
    assert.deepEqual(restored.bytes, bytes)
    const restoredWorkspace = restored.modules.attendance.workbench!
    assert.equal(day(restoredWorkspace).pending, false)
    assert.deepEqual(units(restoredWorkspace), units(w))
  }
})

void test('monthly day totals equal employee rows and export with the existing hour sheets', /* 天数月度合计应等于各员工行之和，并与工时报表一同导出。 */ () => {
  const w = defaultWorkspace()
  w.supplements = [note({ type: '外出' })]
  const s = source(), results = calculateWorkbench(s, month, w)
  const reports = makeAttendanceReports(s, results, month, w)
  const total = reports.dayRows.at(-1)!
  for (let i = 3; i < reports.dayRows[0].length; i++) {
    assert.equal(total[i], reports.dayRows.slice(1, -1).reduce(/* 对员工行的当前天数分类求和，与月合计对照。 */ (n, row) => n + Number(row[i]), 0))
  }
  const book = read(exportTables(reports.reportSheets), { type: 'array' })
  assert.deepEqual(book.SheetNames, ['使用说明', '考勤明细', '工时表', '天数统计'])
  assert.ok(JSON.stringify(utils.sheet_to_json(book.Sheets['天数统计'], { header: 1 })).includes('待确认天数'))
})

void test('rest confirmation follows custom working times while legacy full-day records remain readable', /* 休息确认按自定义班时取值，兼容历史全天记录。 */ () => {
  const w = defaultWorkspace()
  w.rules.points[0].scheduled = '08:30'
  w.rules.points[3].scheduled = '17:30'
  assert.doesNotThrow(/* 使用自定义班次边界内的确认时段，应允许保存。 */ () => saveSupplement(w, note({ start: '08:30', end: '17:30' }), members, month))
  assert.throws(/* 新登记跨越班次边界的全天时段应拒绝。 */ () => saveSupplement(w, note({ start: '00:00', end: '23:59:59' }), members, month), /班次范围/)
  const legacy = note({ start: '00:00', end: '23:59:59' })
  delete legacy.confirmSchedule
  const restored = saveSupplement(w, legacy, members, month)
  assert.equal(day(restored).pending, false)
})

void test('迟到只扣除到岗前的获批假期，再应用宽限', /* 比较不同假期边界、其他员工及宽限的两种计算方式。 */ () => {
  const s = source(monday, ['10:45', '12:00', '14:00', '18:00'])
  const w = defaultWorkspace()
  const leave = note({ type: '年假', date: monday, start: '09:30', end: '10:30' })
  for (const [start, end, minutes] of [
    ['09:30', '10:30', 45], ['10:30', '11:30', 90], ['11:00', '12:00', 105],
    ['09:00', '10:00', 45], ['09:00', '11:00', 0],
  ] as const) {
    w.supplements = [{ ...leave, start, end }]
    assert.equal(day(w, s, monday).lateSeconds, minutes * 60)
  }
  w.supplements = [{ ...leave, employee: '002' }]
  assert.equal(day(w, s, monday).lateSeconds, 105 * 60)
  w.supplements = [leave]
  const result = day(w, s, monday)
  assert.equal(result.sessions[0].lateSeconds, 45 * 60)
  assert.equal(result.leaveSeconds, 3600)
  w.rules.graceMinutes = 5
  w.rules.lateMode = 'scheduled'
  assert.equal(day(w, s, monday).lateSeconds, 45 * 60)
  w.rules.lateMode = 'excess'
  assert.equal(day(w, s, monday).lateSeconds, 40 * 60)
})
