import assert from 'node:assert/strict'
import test from 'node:test'
import { read, write } from 'xlsx'
import { bulkTemplate, inspectBulk } from '../src/domain/attendance-bulk.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { readAttendanceSource } from '../src/domain/attendance-workbench/source.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import { defaultWorkspace, type AttendanceSource } from '../src/domain/attendance-workbench/types.ts'
import { suggestMapping, type DataVersion } from '../src/domain/project.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'

const month = '2026-11'
/** 为单一员工构造带原单元格编号的真实格式打卡，复算不依赖生产记录。 */
function attendance(date: string, times: string[]): AttendanceSource {
  return { layout: 'mapped', employees: [{ id: '001', name: '甲', department: '' }], issues: [],
    occupiedCells: times.length,
    punches: times.map(/* 每次打卡独立编号，保留时刻和源单元格。 */ (raw, index) => ({
      employee: '001', date, raw, id: String(index), cell: 'A' + (index + 2), seconds: seconds(raw),
    })) }
}

void test('平铺打卡的工号和姓名列继续使用列映射', /* 两种列顺序都应读出同一个工号与两条真实记录。 */ () => {
  for (const header of [['工号', '姓名', '打卡时间'], ['工号', '部门', '姓名', '打卡时间']]) {
    const rows = [header, ...['09:00', '18:00'].map(/* 用日期时间字段生成同日两条流水。 */ (time) =>
      header.map(/* 按不同顺序生成具有相同含义的字段。 */ (name) => ({ 工号: '001', 姓名: '甲', 部门: '财务', 打卡时间: '2026-11-19 ' + time })[name]!))]
    const data: DataVersion = { id: 'table', label: '合成', kind: 'source', sheetName: '打卡', date1904: false, rows, sourceRows: [2, 3] }
    const result = readAttendanceSource(data, month, suggestMapping(rows))
    assert.equal(result.layout, 'mapped')
    assert.equal(result.employees[0].id, '001')
    assert.equal(result.punches.length, 2)
    assert.deepEqual(result.issues, [])
  }
})

void test('带日期文字的区块日号行仍可导入', /* 确保区分平铺表头时保留旧月表的辅助文字列。 */ () => {
  const rows = [['工号', '001', '姓名', '甲'], ['日期', 1, 2], ['', '09:00', '18:00']]
  const data: DataVersion = { id: 'block', label: '合成', kind: 'source', sheetName: '打卡', date1904: false, rows, sourceRows: [2, 3] }
  const result = readAttendanceSource(data, month, suggestMapping(rows))
  assert.equal(result.layout, 'blocks')
  assert.deepEqual(result.issues, [])
  assert.equal(result.punches.length, 2)
})

void test('休息日确认上午出勤后仍保留有据的下午加班', /* 单独列示三小时正常出勤和四小时加班。 */ () => {
  const date = '2026-11-21', w = defaultWorkspace(true)
  w.supplements = [
    { id: 'am', type: '确认出勤', start: '09:00', end: '12:00', confirmSchedule: true, reason: '上午值班', employee: '001', date },
    { id: 'pm', type: '加班', start: '14:00', end: '18:00', reason: '已登记', employee: '001', date },
  ]
  const day = calculateWorkbench(attendance(date, ['09:00', '12:00', '14:00', '18:00']), month, w)
    .find(/* 找出当月有登记的那个休息日。 */ (day) => day.date === date)!
  assert.equal(day.workedSeconds, 3 * 3600)
  assert.equal(day.expectedSeconds, 3 * 3600)
  assert.equal(day.overtimeSeconds, 4 * 3600)
})

void test('两卡制工作日保留班次内午休的原加班口径', /* 午休起止都有卡和登记时仍按原工作日班次边界扣除。 */ () => {
  const date = '2026-11-19', w = defaultWorkspace(false)
  w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
  w.supplements = [{ id: 'noon', employee: '001', date, type: '加班', start: '12:00', end: '13:00', reason: '核对原规则' }]
  const day = calculateWorkbench(attendance(date, ['09:00', '12:00', '13:00', '18:00']), month, w)
    .find(/* 找到有午间登记的工作日。 */ (item) => item.date === date)!
  assert.equal(day.overtimeSeconds, 0)
})

void test('Excel 两种日期系统都能关联批量预览的原卡与异常', /* 将真实工作簿回读后核对预览中的两列原始证据。 */ async () => {
  const date = '2026-11-19', w = defaultWorkspace(true), source = attendance(date, ['09:00'])
  const binding = { projectId: 'demo', inputId: 'source', month }
  for (const date1904 of [false, true]) {
    const tables = await bulkTemplate(binding, source, [], w)
    const serial = 46345 - (date1904 ? 1462 : 0)
    tables[1].rows = [...tables[1].rows.slice(0, 10), ['001', '甲', serial, '', '', '补卡', '12:00', '12:00', '补录']]
    const book = read(exportTables(tables), { type: 'array' })
    book.Workbook = { WBProps: { date1904 } }
    const bytes = new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' }))
    const [row] = (await inspectBulk(bytes, 'demo.xlsx', binding, source, w)).rows
    assert.equal(row.status, '通过')
    assert.equal(row.raw[2], date)
    assert.match(row.currentProblem ?? '', /缺卡/)
    assert.equal(row.raw[4], '09:00:00')
  }
})
