import assert from 'node:assert/strict'
import test from 'node:test'
import { read, utils, write } from 'xlsx'
import { applyBulk, bulkTemplate, inspectBulk } from '../src/domain/attendance-bulk.ts'
import { persistAttendance, upgradeAttendancePolicy } from '../src/domain/attendance-project.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { readAttendanceSource } from '../src/domain/attendance-workbench/source.ts'
import { defaultWorkspace, type Supplement } from '../src/domain/attendance-workbench/types.ts'
import { createProject, versionById, type Project } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { exportTables, type Cell } from '../src/domain/spreadsheet.ts'
import { executeTask } from '../src/workers/tasks.ts'
import { restoreCleaningSums } from '../src/cleaning/restore-sums.ts'

const month = '2026-10'
const date = month + '-26'
const note: Supplement = {
  employee: '001', id: 'approval-26', date, type: '事假',
  start: '09:00', end: '12:00', reason: '原申请写“一般请假”，保留原文。',
}

/** 26 个工作日，前 25 天四次打卡，第 26 天上午请假、下午正常出勤。 */
function monthlyProject(calculated = true) {
  const rows = [['工号', '日期', '打卡时间']]
  for (let day = 1; day <= 26; day++) {
    for (const time of day === 26 ? ['14:00', '18:00'] : ['09:00', '12:00', '14:00', '18:00'])
      rows.push(['001', month + '-' + String(day).padStart(2, '0'), time])
  }
  const book = utils.book_new()
  utils.book_append_sheet(book, utils.aoa_to_sheet(rows), '打卡')
  const project = createProject(write(book, { type: 'buffer', bookType: 'xlsx' }), '十月考勤.xlsx', 'attendance')
  const workbench = defaultWorkspace(true)
  workbench.rules.restWeekdays = []
  workbench.rules.restDates = [27,28,29,30,31].map(day => month + '-' + day)
  workbench.symbols.事假 = '事批'
  workbench.supplements = [{ ...note }]
  workbench.journal = [{ at: date, action: '修改', before: { ...note, reason: '修改前的请假说明' }, after: { ...note } }]
  const state = { ...project.modules.attendance, workbench, calculated,
    config: { ...project.modules.attendance.config, month, mapping: {
      shape: 'punches' as const, employee: 0, date: 1, stamp: 2, arrival: -1, departure: -1,
    } } }
  if (calculated) return persistAttendance(project, state)
  return { ...project, modules: { ...project.modules, attendance: state } }
}

/** 走与前端相同的计算及导出入口，把 XLSX 重新读取后按原工作表的真实表头核对。 */
function exportedRows(project: Project) {
  const { workbench, inputId, config } = project.modules.attendance
  assert.ok(workbench)
  const source = readAttendanceSource(versionById(project, inputId), month, config.mapping)
  const days = calculateWorkbench(source, month, workbench)
  const { reportSheets } = makeAttendanceReports(source, days, month, workbench)
  const workbook = read(exportTables(reportSheets), { type: 'array' })
  assert.deepEqual(workbook.SheetNames, ['使用说明', '考勤明细', '工时表', '天数统计'])
  const rows = (sheet: string) => utils.sheet_to_json<Cell[]>(workbook.Sheets[sheet], { header: 1, blankrows: true, defval: null })
  return { hours: rows('工时表'), days: rows('天数统计'), calendar: rows('考勤明细') }
}

/** 通过表头查找本例员工的数据，同时防止不同假别误占同一列。 */
function expectColumns(rows: Cell[][], values: Record<string, number>) {
  const headers = rows[2]
  const labels = headers.filter(header => header !== null && header !== '')
  assert.equal(new Set(labels).size, labels.length)
  assert.equal(headers.some(header => /^(一般请假|请假)(天数|小时|\(h\))$/.test(String(header))), false)
  const employee = rows[3]
  assert.equal(employee[0], '001')
  for (const [label, expected] of Object.entries(values)) {
    assert.ok(headers.includes(label), label)
    assert.equal(employee[headers.indexOf(label)], expected, label)
  }
}

/** 在项目记录及修改历史中模拟旧版本存下的标准名称和显示名称。 */
function legacyProject(alias: string, calculated: boolean) {
  const project = monthlyProject(calculated)
  const state = project.modules.attendance
  state.calculationPolicy = 'attendance-v11-compact-report-notes'
  const workbench = state.workbench!
  for (const record of [workbench.supplements[0], workbench.journal[0].before!, workbench.journal[0].after!])
    Object.assign(record, { type: alias })
  Object.assign(workbench.symbols, { 请假: '旧符' })
  return project
}

void test('真实 XLSX 中上午三小时事假计半天，五类休假各占一列并只汇总一次', () => {
  const { hours, days, calendar } = exportedRows(monthlyProject())
  expectColumns(days, { 应出勤天数: 26, 出勤天数: 25.5, 休假合计天数: .5, 事假天数: .5, 登记旷工天数: 0,
    待确认天数: 0, 休息天数: 5, 年假天数: 0, 调休天数: 0, 病假天数: 0, 其他假天数: 0 })
  expectColumns(hours, { '应出勤(h)': 182, '认可工时(h)': 179, '休假合计(h)': 3, '事假(h)': 3,
    '登记旷工(h)': 0, '未确认(h)': 0, '年假(h)': 0, '调休(h)': 0, '病假(h)': 0, '其他假(h)': 0 })
  assert.equal(calendar[3][4 + 25], '事批')
  assert.equal(calendar[4][4 + 25], '✓')
})

void test('普通及加密旧项目经真实恢复流程归并，草稿和已算项目都保留原记录及原因', async () => {
  for (const [alias, calculated, password] of [['请假', true, undefined], ['一般请假', false, '试用密码']] as const) {
    const previous = legacyProject(alias, calculated)
    const initialCount = previous.versions.length
    const saved = await packProject(previous, password)
    const restored = await unpackProject(saved, password)
    const prepared = await executeTask({ kind: 'prepare', input: { project: restored } }) as ReturnType<typeof restoreCleaningSums>
    const current = upgradeAttendancePolicy(prepared.project)
    const { workbench } = current.modules.attendance
    assert.ok(workbench)
    assert.equal(workbench.supplements.length, 1)
    assert.deepEqual(workbench.supplements.map(r=>[r.type,r.id,r.reason]), [['事假', note.id, note.reason]])
    assert.deepEqual([workbench.journal[0].before,workbench.journal[0].after].map(r=>[r?.type,r?.reason]), [
      ['事假', '修改前的请假说明'], ['事假', note.reason],
    ])
    assert.equal(workbench.symbols.事假, '事批')
    assert.strictEqual(upgradeAttendancePolicy(current), current)
    assert.equal(current.modules.attendance.calculated, calculated)
    assert.equal(current.versions.length, initialCount + (calculated ? 2 : 0))
    const { hours } = exportedRows(current)
    const entries = hours.slice(hours.findIndex(row=>row[0] === '补充记录') + 2)
    assert.deepEqual(entries[0].slice(0,6), [note.employee,date,'事假',note.start,note.end,note.reason])
    assert.equal(JSON.parse(String(entries.find(row=>row[1] === '修改')![3])).reason, note.reason)
  }
})

void test('同批及跨批用旧名和事假申报同一时段时只算一笔；其他假别保持独立', async () => {
  const p = monthlyProject()
  const { workbench: w, inputId, config } = p.modules.attendance
  assert.ok(w)
  const source = readAttendanceSource(versionById(p, inputId), month, config.mapping)
  const binding = { projectId: p.id, inputId, month }
  const tables = await bulkTemplate(binding, source, [], w)
  const template = tables.find(t => t.name === '补充模板')!
  const row = (day: string, type: string) => ['001','001',day,'','',type,'09:00','12:00','保留我的原始说明']
  template.rows = [...template.rows.slice(0,10), row(date, '一般请假'), row(month+'-20','请假'),
    row(month+'-20','事假'), row(month+'-19','年假'), row(month+'-18','调休'), row(month+'-16','病假'), row(month+'-15','其他假')]
  const checked = await inspectBulk(exportTables(tables), '旧模板.xlsx', binding, source, w)
  assert.deepEqual(checked.rows.map(r=>[r.status,r.note?.type]), [
    ['重复','事假'], ['通过','事假'], ['重复','事假'], ['通过','年假'], ['通过','调休'], ['通过','病假'], ['通过','其他假'],
  ])
  assert.equal(w.supplements.length, 1)
})

void test('五种假别的天数和工时均不同，导出后仍按各自的分类加总', () => {
  const project = monthlyProject()
  const w = project.modules.attendance.workbench!
  const add = (day: string, type: Supplement['type'], start: string, end: string) =>
    w.supplements.push({ ...note, id: 'day-' + day, date: month + '-' + day, type, start, end })
  add('01', '年假', '09:00', '12:00')
  add('02', '调休', '09:00', '18:00')
  add('03', '病假', '09:00', '18:00')
  add('04', '病假', '09:00', '12:00')
  add('05', '事假', '09:00', '18:00')
  add('06', '事假', '14:00', '18:00')
  add('07', '其他假', '09:00', '18:00')
  add('08', '其他假', '09:00', '18:00')
  add('09', '其他假', '14:00', '18:00')
  const { hours, days } = exportedRows(project)
  expectColumns(days, { 休假合计天数: 7.5, 年假天数: .5, 调休天数: 1, 病假天数: 1.5, 事假天数: 2, 其他假天数: 2.5 })
  expectColumns(hours, { '休假合计(h)': 52, '年假(h)': 3, '调休(h)': 7, '病假(h)': 10, '事假(h)': 14, '其他假(h)': 18 })
})

void test('同一上午前后两段旧新类型合并后计事假半天', () => {
  const project = legacyProject('请假', false)
  const records = project.modules.attendance.workbench!.supplements
  records[0].end = '10:30'
  records.push({ ...note, id: 'next-span', start: '10:30' })
  const { days, hours } = exportedRows(upgradeAttendancePolicy(project))
  expectColumns(days, { 事假天数: .5, 休假合计天数: .5, 待确认天数: 0 })
  expectColumns(hours, { '事假(h)': 3, '休假合计(h)': 3 })
})

void test('未迁移的旧记录只阻止相同时段重复导入；可正常追加当日的其他时段', async () => {
  const project = monthlyProject()
  const { workbench, inputId, config } = project.modules.attendance
  assert.ok(workbench)
  Object.assign(workbench.supplements[0], { type: '一般请假' })
  const source = readAttendanceSource(versionById(project, inputId), month, config.mapping)
  const binding = { projectId: project.id, inputId, month }
  const tables = await bulkTemplate(binding, source, [], workbench)
  const template = tables.find(table => table.name === '补充模板')!
  template.rows.splice(10, template.rows.length - 10,
    ['001', '001', date, '', '', '事假', '09:00', '12:00', '已有审批'],
    ['001', '001', date, '', '', '请假', '14:00', '15:00', '另批一小时'],
  )
  const preview = await inspectBulk(exportTables(tables), '旧模板.xlsx', binding, source, workbench)
  assert.deepEqual(preview.rows.map(row => row.status), ['重复', '通过'])
  const saved = applyBulk(preview, workbench, source, false)
  assert.deepEqual(saved.supplements.map(record => [record.type, record.originalType]), [
    ['事假', '一般请假'], ['事假', '请假'],
  ])
  assert.throws(() => applyBulk(preview, saved, source, false), /已变化/)
  assert.equal(workbench.supplements.length, 1)
})
