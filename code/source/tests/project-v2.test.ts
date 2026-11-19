import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  bindVersion,
  cleanVersion,
  createProject,
  dataRows,
  latestVersionUpdate,
  manualCorrectionVersion,
  migrateProject,
  resultVersion,
} from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { exportWorksheet, importWorkbook, readWorksheet } from '../src/domain/spreadsheet.ts'
import { summarizeRows } from '../src/domain/statistics.ts'
import { calculateAttendance, normalizeAttendance } from '../src/domain/attendance-data.ts'
import type { AttendanceState, DataVersion } from '../src/domain/project.ts'

/** 从固定验收目录读取指定工作簿或 CSV 样例。 */
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL('../docs/acceptance/d0/' + name, import.meta.url)))
/** 生成带已计算状态及相应映射的考勤配置。 */
const configuredAttendance = (state: AttendanceState): AttendanceState => ({
  ...state,
  calculated: true,
  config: { ...state.config, month: '2026-10', workdays: '2026-10-12' },
})

void test('v1 migration retains source rows, blank remarks, cleaned output and source provenance', /* 升级旧项目后保留源行、空备注、清洗结果及来源。 */ () => {
  const bytes = fixture('cleaning.csv')
  const project = migrateProject({
    version: 1,
    bytes,
    fileName: 'cleaning.csv',
    sheetName: 'Sheet1',
    cleaningSheet: 'Sheet1',
  })
  const source = project.versions[0]
  const result = project.versions.find(/* 按结果版本标识找到保存后的清洗数据。 */ (version) => version.id === project.modules.cleaning.resultId)!
  assert.equal(source.rows.length, 6)
  assert.equal(result.rows.length, 5)
  assert.deepEqual(result.sourceRows, [2, 4, 5, 6])
  assert.equal(result.rows[2][2], source.rows[3][2])
  assert.deepEqual(project.bytes, bytes)
  assert.equal(project.modules.chart.inputId, result.id)
  assert.equal(project.lastTool, 'cleaning')
})

void test('cleaning creates an immutable version and downstream changes only after explicit binding', /* 清洗只新增不可变版本，下游输入仅在显式绑定后改变。 */ () => {
  let project = createProject(fixture('cleaning.csv'), 'cleaning.csv', 'cleaning')
  const source = project.versions[0]
  const before = structuredClone(source)
  const cleaned = cleanVersion(source, { trimColumn: 1, deduplicate: true }, [], '')
  project = { ...project, versions: [...project.versions, cleaned] }
  assert.equal(project.modules.chart.inputId, '')
  project = bindVersion(project, 'chart', cleaned.id)
  assert.equal(project.modules.chart.inputId, cleaned.id)
  assert.deepEqual(source, before)
  assert.equal(dataRows(cleaned).length, 5)
  assert.throws(
    /** 清洗时提交不符合来源要求的手动更正，应失败。 */
    () =>
      cleanVersion(source, { trimColumn: -1, deduplicate: false }, [{ row: 1, column: 0, value: 'T99' }], ''),
    /说明/
  )
})

void test('manual correction preserves duplicate rows, surrounding spaces, totals and input provenance', /* 手工更正保留重复行、周边空格、合计和输入来源。 */ () => {
  const source: DataVersion = {
    ...createProject(fixture('cleaning.csv'), 'cleaning.csv', 'cleaning').versions[0],
    rows: [['名称', '金额'], [' 样例 ', '1200'], [' 样例 ', '1020'], ['合计', 2220]],
    sourceRows: [2, 3, 0],
    footerRows: 1,
  }
  const edit = { row: 1, column: 1, value: '1020' }
  const result = manualCorrectionVersion(source, [edit], '对照凭证')
  assert.deepEqual(result.rows, [source.rows[0], source.rows[2], source.rows[2], source.rows[3]])
  assert.deepEqual(source.rows[1], [' 样例 ', '1200'])
  assert.equal(result.footerRows, 1)
  assert.deepEqual(result.sourceRows, source.sourceRows)
  assert.equal(result.parentId, source.id)
  assert.throws(/* 手工修正缺少依据时不能保存。 */ () => manualCorrectionVersion(source, [edit], ' '), /说明/)
  assert.throws(/* 手工修正指向不可更改的行时应拒绝。 */ () => manualCorrectionVersion(source, [{ ...edit, row: 3 }], '对照凭证'), /位置/)
})

void test('plain and encrypted packages preserve all configurations, outputs and references', /* 两类项目包往返后，配置、结果及引用均应保留。 */ async () => {
  let project = createProject(fixture('statistics.csv'), 'statistics.csv', 'chart')
  const source = project.versions[0]
  const output = resultVersion(
    source,
    'chart',
    summarizeRows(source.rows, 0, 1),
    'chart',
    { group: '0', amount: '1' },
    '测试'
  )
  project = {
    ...project,
    versions: [...project.versions, output],
    modules: {
      ...project.modules,
      chart: { inputId: source.id, config: { group: '0', amount: '1' }, resultId: output.id },
    },
  }
  for (const password of [undefined, 'v2-test']) {
    const packed = await packProject(project, password)
    assert.deepEqual(await unpackProject(packed, password), project)
    if (password) await assert.rejects(unpackProject(packed, 'wrong'), /密码错误/)
  }
  const malformed = structuredClone(project)
  malformed.modules.chart.inputId = 'absent'
  await assert.rejects(packProject(malformed), /输入/)
})

void test('generated totals are excluded when a result is reused as a new module input', /* 汇总结果作为新输入使用时，排除自动生成的合计行。 */ () => {
  const project = createProject(fixture('statistics.csv'), 'statistics.csv', 'statistics')
  const data = project.versions[0]
  const output = resultVersion(data, 'statistics', summarizeRows(data.rows, 0, 1), 'statistics', {}, '')
  const second = summarizeRows(dataRows(output), 0, 1)
  assert.equal(second.at(-1)?.[1], 190)
  assert.equal(second.length, 5)
})

void test('mapped punch data preserves D0 decisions and requires conflict confirmation', /* 映射打卡列应沿用既有计算决策，并要求先确认冲突。 */ () => {
  const project = createProject(fixture('attendance.csv'), 'attendance.csv', 'attendance')
  const state = configuredAttendance(project.modules.attendance)
  const before = calculateAttendance(project.versions[0], state)
  assert.equal(before.blocked, true)
  const after = calculateAttendance(project.versions[0], { ...state, choices: { 'A04|2026-10-12': 'out' } })
  assert.equal(after.blocked, false)
  assert.deepEqual(after.summaryRows.at(-1), ['总计', 4, 1, 8, 1, 10, 1, 1])
  assert.match(String(after.detailRows[1][2]), /源表第 2 行/)
})

void test('daily tables retain blank cards, map custom columns and report invalid source rows', /* 逐日汇总表保留空卡，支持自定义列并提示错误源行。 */ () => {
  const project = createProject(
    new TextEncoder().encode(
      '工号,日期,上班时间,下班时间\nA,2026/10/12,9:08,17:20\nB,2026/10/12,,\nC,2026/10/32,9:00,17:30'
    ),
    'daily.csv',
    'attendance'
  )
  const source = project.versions[0]
  const state = configuredAttendance(project.modules.attendance)
  assert.equal(state.config.mapping.shape, 'daily')
  assert.equal(normalizeAttendance(source, state.config.mapping).issues[0].row, 4)
  const cleaned = cleanVersion(
    source,
    { trimColumn: -1, deduplicate: false },
    [{ row: 3, column: 1, value: '2026-10-12' }],
    '核对原表日期'
  )
  const result = calculateAttendance(cleaned, state)
  assert.equal(result.blocked, false)
  assert.deepEqual(
    result.summaryRows.find(/* 在还原结果中查找目标员工的行。 */ (row) => row[0] === 'B'),
    ['B', 1, 0, 0, 0, 0, 1, 1]
  )
  assert.equal(result.detailRows[1][5], 8)
  assert.equal(result.detailRows[1][6], 10)
  assert.match(String(result.detailRows[3][2]), /源表第 4 行/)
})

void test('Excel numeric dates respect the workbook date system and entirely missing cards remain missing', /* Excel 数值日期以工作簿日期制为准，双端缺卡应保持缺失。 */ () => {
  const project = createProject(fixture('attendance.csv'), 'attendance.csv', 'attendance')
  const serial = (Date.UTC(2026, 9, 12) - Date.UTC(1899, 11, 30)) / 86400000
  const data: DataVersion = {
    ...project.versions[0],
    date1904: true,
    rows: [
      ['工号', '日期', '上班时间', '下班时间'],
      ['A', serial - 1462, 9 / 24, 17.5 / 24],
    ],
    sourceRows: [2],
  }
  const state = configuredAttendance({
    ...project.modules.attendance,
    config: {
      ...project.modules.attendance.config,
      mapping: { shape: 'daily', employee: 0, date: 1, arrival: 2, departure: 3, stamp: -1 },
    },
  })
  assert.equal(normalizeAttendance(data, state.config.mapping).issues.length, 0)
  assert.equal(calculateAttendance(data, state).detailRows[1][4], '取卡完成')
  const missing = { ...data, rows: [data.rows[0], ['A', serial - 1462, null, null]] } as DataVersion
  assert.equal(calculateAttendance(missing, state).detailRows[1][4], '缺上下班卡')
})

void test('upstream sibling results are offered without replacing a referenced input', /* 推荐可用的同源结果，但不能擅自替换已绑定输入。 */ () => {
  let project = createProject(fixture('cleaning.csv'), 'cleaning.csv', 'cleaning')
  const source = project.versions[0]
  const first = cleanVersion(source, { trimColumn: 1, deduplicate: true }, [], '')
  project = { ...project, versions: [...project.versions, first] }
  project = bindVersion(project, 'chart', first.id)
  const second = cleanVersion(source, { trimColumn: 1, deduplicate: true }, [], '')
  project = { ...project, versions: [...project.versions, second] }
  assert.equal(latestVersionUpdate(project, first)?.id, second.id)
  assert.equal(project.modules.chart.inputId, first.id)
})

void test('shared CSV writer preserves Unicode, quoting, newlines and blank cells', /* CSV 写出保留 Unicode、引号、换行及空单元格。 */ () => {
  const rows = [
    ['名称', '备注'],
    ['甲,乙', '两行\n内容'],
    ['丙', null],
  ]
  const bytes = exportWorksheet(rows, '数据', 'csv')
  const workbook = importWorkbook(bytes, 'roundtrip.csv')
  assert.deepEqual(readWorksheet(workbook, workbook.SheetNames[0]), rows)
})
