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
function source(date = saturday, times = ['09:00', '12:00', '14:00', '18:00']): AttendanceSource {
  return { layout: 'mapped', employees: members, issues: [], occupiedCells: times.length,
    punches: times.map((time, i) => ({ id: 'p' + i, employee: '001', date, seconds: seconds(time), cell: 'A' + (i + 2), raw: time })) }
}
function note(patch: Partial<Supplement> = {}): Supplement {
  return { id: 'note', employee: '001', date: saturday, type: '休息日确认',
    start: '09:00', end: '18:00', reason: '合成核实', confirmSchedule: true, ...patch }
}
function day(w: AttendanceWorkspace, s = source(), date = saturday) {
  return calculateWorkbench(s, month, w).find((d) => d.employee === '001' && d.date === date)!
}
function units(w: AttendanceWorkspace, s = source(), date = saturday) {
  return Object.fromEntries(dayCountHeaders.map((header, i) => [header, countDay(day(w, s, date), w)[i]]))
}
const binding = { projectId: 'synthetic-project', inputId: 'synthetic-input', month }
async function templateRows(rows: (string | number)[][], legacy = false, w = defaultWorkspace()) {
  const tables = await bulkTemplate(binding, source(), [], w)
  if (legacy) {
    tables[1].rows[0][1] = '1'
    tables[1].rows[9] = tables[1].rows[9].filter((_, i) => i !== 3 && i !== 4)
  }
  tables[1].rows = [...tables[1].rows.slice(0, 10), ...rows]
  return exportTables(tables)
}
const entry = (type = '确认休息', start = '09:00', end = '18:00', reason = '已核实') =>
  ['001', '示例甲', saturday, '伪造参考，不应作为计算依据', '伪造打卡', type, start, end, reason]

void test('scheduled rest confirmation clears both markers and preserves punches, other employee and rules', () => {
  const w = defaultWorkspace(), s = source(), before = structuredClone({ w, s })
  const old = calculateWorkbench(s, month, w)
  const next = saveSupplement(w, note(), members, month)
  const results = calculateWorkbench(s, month, next), target = day(next, s)
  assert.equal(target.pending, false)
  assert.ok(target.sessions.every((session) => !session.pending))
  assert.equal(target.expectedSeconds, 0)
  assert.equal(target.workedSeconds, 0)
  assert.deepEqual(target.punches, old.find((d) => d.employee === '001' && d.date === saturday)!.punches)
  assert.deepEqual(results.filter((d) => d.employee === '002'), old.filter((d) => d.employee === '002'))
  assert.deepEqual({ w, s }, before)
  assert.deepEqual(next.rules, w.rules)
  assert.equal(day(removeSupplement(next, 'note', '撤回审核')).pending, true)
})

void test('half-day rest confirmation resolves only the covered half', () => {
  const w = defaultWorkspace()
  w.supplements = [note({ end: '12:00' })]
  const result = day(w)
  assert.equal(result.sessions[0].pending, false)
  assert.equal(result.sessions[1].pending, true)
  assert.equal(result.pending, true)
})

void test('new weekend annual leave activates only its intersecting half for that employee', () => {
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
  assert.ok(day(legacy).issues.some((issue) => issue.includes('休息日登记休假')))
})

void test('whole-day business is counted once within attendance and does not duplicate worked hours', () => {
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

void test('partial-hour leave retains exact hours and marks only the mixed half unresolved', () => {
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

void test('adjacent same-type intervals combine to one half; mixed leave types do not receive forced day allocation', () => {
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

void test('two-punch shifts use midpoint halves, retaining original total hours', () => {
  const w = defaultWorkspace(false)
  w.supplements = [note({ date: monday, type: '年假', end: '13:30' })]
  const result = day(w, source(monday, ['13:30', '18:00']), monday)
  assert.equal(result.leaveSeconds, 4.5 * 3600)
  assert.equal(result.workedSeconds, 4.5 * 3600)
  assert.equal(units(w, source(monday, ['13:30', '18:00']), monday)['年假天数'], 0.5)
  assert.equal(units(w, source(monday, ['13:30', '18:00']), monday)['出勤天数'], 0.5)
})

void test('rest confirmations cannot overlap newly confirmed leave and invalid confirmation markers are rejected', () => {
  const w = defaultWorkspace()
  w.supplements = [note({ type: '年假' })]
  assert.throws(() => saveSupplement(w, note({ id: 'rest' }), members, month), /重叠/)
  const bad = structuredClone(w) as unknown as { supplements: { confirmSchedule: unknown }[] }
  bad.supplements[0].confirmSchedule = 'true'
  assert.throws(() => validateWorkspace(bad), /结构/)
})

void test('XLSX template contains independent examples, frozen identity columns, grey reference cells and real list validation', async () => {
  const w = defaultWorkspace(), tables = await bulkTemplate(binding, source(), calculateWorkbench(source(), month, w), w)
  assert.deepEqual(tables.map((table) => table.name), ['异常清单', '补充模板', '填写示范'])
  assert.ok(tables[1].rows[10][3])
  const files = unzipSync(exportTables(tables))
  const xml = strFromU8(files['xl/worksheets/sheet2.xml'])
  assert.match(xml, /dataValidation type="list"/)
  assert.match(xml, /sqref="F11:F2010"/)
  assert.match(xml, /确认休息/)
  assert.match(xml, /xSplit="3" ySplit="10"/)
  assert.match(xml, /<row r="1" hidden="1"/)
  assert.match(xml, /<c r="A11"[^>]*s="/)
  assert.match(xml, /<c r="F10"[^>]*>/)
})

void test('V2 bulk confirmation recalculates actual problems and requires explicit apply', async () => {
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
  const repeated = await inspectBulk(bytes, 'template.xlsx', binding, source(), next)
  assert.equal(repeated.rows[0].status, '重复')
})

void test('old V1 templates remain readable without silently changing their historical schedule semantics', async () => {
  const w = defaultWorkspace()
  const bytes = await templateRows([['001', '示例甲', saturday, '年假', '09:00', '12:00', '旧表']], true)
  const preview = await inspectBulk(bytes, 'old.xlsx', binding, source(), w)
  assert.equal(preview.rows[0].status, '通过')
  assert.equal(preview.rows[0].note!.confirmSchedule, undefined)
  assert.equal(day(applyBulk(preview, w, source(), false)).leaveSeconds, 0)
})

void test('V2 paste bypassing list validation, formulas, missing reasons and conflicting actions are rejected without partial writes', async () => {
  const w = defaultWorkspace(), rows = [entry('错误类型'), entry('补卡', '09:00', '09:00', '')]
  const bytes = await templateRows(rows)
  const preview = await inspectBulk(bytes, 'bad.xlsx', binding, source(), w)
  assert.deepEqual(preview.rows.map((row) => row.status), ['错误', '错误'])
  assert.throws(() => applyBulk(preview, w, source(), false), /存在错误/)
  const book = read(await templateRows([entry()]), { type: 'array' })
  book.Sheets['补充模板'].F11.f = '"确认休息"'
  const formula = await inspectBulk(new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' })), 'formula.xlsx', binding, source(), w)
  assert.equal(formula.rows[0].status, '错误')
  const conflict = await inspectBulk(await templateRows([entry(), entry('年假')]), 'conflict.xlsx', binding, source(), w)
  assert.ok(conflict.rows.every((row) => row.status === '错误'))
  const fixedTables = bulkErrorTables(preview)
  assert.ok(fixedTables[1].template)
  assert.match(strFromU8(unzipSync(exportTables(fixedTables))['xl/worksheets/sheet2.xml']), /dataValidation/)
})

void test('confirmation and half-day counts survive plain and encrypted V4 backup with source bytes unchanged', async () => {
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

void test('monthly day totals equal employee rows and export with the existing hour sheets', () => {
  const w = defaultWorkspace()
  w.supplements = [note({ type: '外出' })]
  const s = source(), results = calculateWorkbench(s, month, w)
  const reports = makeAttendanceReports(s, results, month, w)
  const total = reports.dayRows.at(-1)!
  for (let i = 3; i < reports.dayRows[0].length; i++) {
    assert.equal(total[i], reports.dayRows.slice(1, -1).reduce((n, row) => n + Number(row[i]), 0))
  }
  const book = read(exportTables(reports.reportSheets), { type: 'array' })
  assert.deepEqual(book.SheetNames, ['考勤明细', '工时表', '天数统计'])
  assert.ok(JSON.stringify(utils.sheet_to_json(book.Sheets['天数统计'], { header: 1 })).includes('待确认半天数'))
})

void test('rest confirmation follows custom working times while legacy full-day records remain readable', () => {
  const w = defaultWorkspace()
  w.rules.points[0].scheduled = '08:30'
  w.rules.points[3].scheduled = '17:30'
  assert.doesNotThrow(() => saveSupplement(w, note({ start: '08:30', end: '17:30' }), members, month))
  assert.throws(() => saveSupplement(w, note({ start: '00:00', end: '23:59:59' }), members, month), /班次范围/)
  const legacy = note({ start: '00:00', end: '23:59:59' })
  delete legacy.confirmSchedule
  const restored = saveSupplement(w, legacy, members, month)
  assert.equal(day(restored).pending, false)
})
