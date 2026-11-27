import test from 'node:test'
import assert from 'node:assert/strict'
import { read } from 'xlsx'
import { columnKeys, orderedWidths } from '../src/project-ui/table-column-widths.ts'
import { createProject } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { exportWorksheet, type Cell } from '../src/domain/spreadsheet.ts'

void test('移动、隐藏和追加列时，列宽跟随原字段', () => {
  const saved = { 'source:1': 168, 'field:含税金额': 210 }
  assert.deepEqual(orderedWidths(columnKeys(['含税金额', '部门', '日期'], [-1, 1, 2]), saved),
    [210, 168, 140])
  assert.equal(orderedWidths(columnKeys(['日期'], [2]), saved), undefined)
})

void test('旧项目按默认列宽打开，新项目包恢复列宽和清洗步骤', async () => {
  const project = createProject(new TextEncoder().encode('部门,金额\r\n行政,100'), '费用.csv', 'cleaning')
  const original = await unpackProject(await packProject(project))
  assert.deepEqual(original, project)
  const edited = { ...project, tableColumnWidths: { cleaning: { 'source:1': 184 } } }
  assert.deepEqual(await unpackProject(await packProject(edited)), edited)
  assert.deepEqual(edited.modules.cleaning, project.modules.cleaning)
})

void test('XLSX 记录调宽像素并保留类型与日期格式，CSV 字节不受影响', () => {
  const rows: Cell[][] = [['日期', '金额'], [45001, 88.25]]
  const dates = { date1904:false, cells: [[1,0,'yyyy/mm/dd','2023/03/16']] as [number,number,string,string][] }
  const original = exportWorksheet(rows, '明细', 'xlsx', dates)
  const updated = exportWorksheet(rows, '明细', 'xlsx', dates, [184, 96])
  const sheet = (bytes: Uint8Array) => read(bytes, {cellStyles: true}).Sheets['明细']
  assert.equal(sheet(original)['!cols'], undefined)
  assert.deepEqual(sheet(updated)['!cols']?.map(c => c.wpx), [184, 96])
  for (const address of ['A1','B1','A2','B2']) assert.deepEqual(sheet(updated)[address], sheet(original)[address])
  assert.deepEqual(exportWorksheet(rows, '明细', 'csv', dates, [184, 96]), exportWorksheet(rows, '明细', 'csv', dates))
})
