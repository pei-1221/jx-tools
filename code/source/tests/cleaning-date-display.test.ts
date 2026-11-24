import assert from 'node:assert/strict'
import test from 'node:test'
import { CFB, read, utils, write } from 'xlsx'
import { createProject } from '../src/domain/project.ts'
import { exportWorksheet, worksheetDateDisplay, worksheetDateEntries } from '../src/domain/spreadsheet.ts'
import type { ExportDates } from '../src/domain/spreadsheet.ts'
import { runCleaning } from '../src/cleaning/engine.ts'
import { newStep } from '../src/cleaning/catalog.ts'

void test('date preview reads the source formats and preserves serials, plain numbers and time-only cells', /* 按源单元格格式预览，保留日期序号、普通数值和纯时间。 */ () => {
  const workbook = utils.book_new()
  const sheet = utils.aoa_to_sheet([
    ['日期', '普通数字', '时间', '日期时间', '文本'],
    [46025, 46025, 0.5, 46025.5, '2026/1/3'],
    [46025, null, 0.5, 46025.5, '46025'],
  ])
  sheet.A2.z = 'yyyy/m/d'
  sheet.A3.z = 'yyyy"年"m"月"d"日"'
  sheet.C2.z = 'h:mm:ss'
  sheet.C3.z = '[h]:mm'
  sheet.D2.z = 'yyyy-mm-dd hh:mm'
  sheet.D3.z = 'yyyy-mm-dd hh:mm'
  utils.book_append_sheet(workbook, sheet, '原表')
  const bytes = new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }))
  const project = createProject(bytes, '样例.xlsx', 'cleaning')
  const input = project.versions[0]
  const display = worksheetDateDisplay(project.sources![0].bytes, project.fileName, input.sheetName)!
  assert.deepEqual(input.rows[1], [46025, 46025, 0.5, 46025.5, '2026/1/3'])
  assert.equal(display(2, 0, input.rows[1][0]), '2026/1/3')
  assert.equal(display(3, 0, input.rows[2][0]), '2026年1月3日')
  assert.equal(display(2, 3, input.rows[1][3]), '2026-01-03 12:00')
  for (const column of [1, 4]) assert.equal(display(2, column, input.rows[1][column]), undefined)
  assert.equal(display(2, 2, input.rows[1][2]), '12:00:00')
  assert.equal(display(3, 2, input.rows[2][2]), '12:00')
  assert.equal(display(2, 0, 46026), undefined)
  assert.equal(display(2, 0, '2026-01-03'), undefined)
  assert.equal(runCleaning(input, [newStep('date', [0])]).rows[1][0], '2026-01-03')
  assert.equal(worksheetDateDisplay(bytes, '样例.xlsx', '其他工作表'), undefined)
  assert.equal(worksheetDateDisplay(bytes, '样例.csv', '原表'), undefined)
  assert.equal(worksheetDateDisplay(new Uint8Array(), '样例.xlsx', '原表'), undefined)
})

void test('交易时间按源格样式显示，导出重开后仍可用原数值计算', /* 验证交易时间按源格样式显示，导出重开后仍可用原数值计算。 */ () => {
  const workbook = utils.book_new()
  const times = [0.437627314814815, null, 1/3, 0.375, 0.375, 1.375, 0]
  const patterns = ['h:mm:ss', null, 'h:mm:ss', 'hh:mm', null, '[h]:mm', 'h:mm:ss']
  const expected = ['10:30:11', null, '8:00:00', '09:00', null, '33:00', '0:00:00']
  const sheet = utils.aoa_to_sheet([['交易时间'], ...times.map(/* 把各个时间样例写成单列。 */ value => [value])])
  patterns.forEach(/* 为样本设置指定的时间格式。 */ (pattern, i) => { if (pattern) sheet['A'+(i+2)].z = pattern })
  utils.book_append_sheet(workbook, sheet, '流水')
  for (const extension of ['xlsx','xls'] as const) {
    const bytes = new Uint8Array(write(workbook,{type:'array',bookType:extension}))
    const name = '流水.'+extension
    const input = createProject(bytes,name,'cleaning').versions[0]
    const dates = worksheetDateEntries(bytes,name,'流水')!.dates
    const cells: ExportDates['cells'] = []
    times.forEach(/* 逐项核对导入后的时间文本和原始数值。 */ (value,i) => {
      const entry = dates.get(0)?.get(input.sourceRows[i])
      assert.equal(entry?.text ?? null, expected[i])
      assert.equal(input.rows[i+1][0],value)
      if (entry) cells.push([i+1,0,entry.format,entry.text])
    })
    const exported = exportWorksheet(input.rows,'流水','xlsx',{date1904:false,cells})
    const result = read(exported,{type:'array',cellNF:true}).Sheets['流水']
    times.forEach(/* 逐格核对导出工作簿的数值、空值与格式。 */ (value,i) => {
      const cell = result['A'+(i+2)]
      if (value === null) { assert.equal(cell,undefined); return }
      assert.equal(cell.t,'n')
      assert.equal(cell.v,value)
      assert.equal(cell.z,patterns[i] ?? 'General')
      assert.equal(cell.w,expected[i] ?? String(value))
    })
    assert.equal(Math.round((result.A2.v-result.A4.v)*86400),9011)
  }
})

void test('date preview respects the 1904 epoch and ranges that start away from A1', /* 验证 1904 日期系统以及起始位置不在首格的数据范围。 */ () => {
  const workbook = utils.book_new()
  workbook.Workbook = { WBProps: { date1904: true } }
  const sheet = {
    '!ref': 'C4:D7',
    C4: { t: 's', v: '日期' },
    D4: { t: 's', v: '普通数字' },
    C5: { t: 'n', v: 44563, z: 'yyyy-mm-dd' },
    D5: { t: 'n', v: 44563 },
    C7: { t: 'n', v: 44564, z: 'yyyy/mm/dd' },
  } satisfies Parameters<typeof utils.book_append_sheet>[1]
  utils.book_append_sheet(workbook, sheet, '偏移表')
  for (const extension of ['xlsx', 'xls'] as const) {
    const bytes = new Uint8Array(write(workbook, { type: 'array', bookType: extension }))
    const name = '样例.' + extension
    const source = createProject(bytes, name, 'cleaning').versions[0]
    const display = worksheetDateDisplay(bytes, name, source.sheetName)!
    assert.equal(source.rows[1][0], 44563)
    assert.equal(display(source.sourceRows[0], 0, 44563), '2026-01-03')
    assert.equal(display(source.sourceRows[0], 1, 44563), undefined)
    assert.equal(display(source.sourceRows[2], 0, 44564), '2026/01/04')
  }
})

void test('WPS built-in short and Chinese long dates keep their original display in the same column', /* 同一列中 WPS 短日期和中文长日期保留各自显示。 */ () => {
  const workbook = utils.book_new()
  const sheet = utils.aoa_to_sheet([
    ['日期'],
    [45294],
    [20240105],
    [45297],
    [45298],
    ['2024-13-08'],
  ])
  sheet.A2.z = 'm/d/yy'
  sheet.A4.z = sheet.A5.z = 'yyyy"年"m"月"d"日"'
  utils.book_append_sheet(workbook, sheet, '日期样例')
  const workbookBytes = new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }))
  const packageFile = CFB.read(workbookBytes, { type: 'array' })
  const styles = CFB.find(packageFile, '/xl/styles.xml')
  const xml = new TextDecoder().decode(styles.content)
  const custom = xml.match(/<numFmt numFmtId="(\d+)" formatCode="yyyy[^>]+\/>/)
  assert.ok(custom)
  styles.content = new TextEncoder().encode(
    xml.replace(custom[0], '').replace('numFmtId="' + custom[1] + '"', 'numFmtId="31"')
  )
  styles.size = styles.content.length
  const bytes = new Uint8Array(CFB.write(packageFile, { type: 'array', fileType: 'zip' }))
  const input = createProject(bytes, '样例.xlsx', 'cleaning').versions[0]
  const display = worksheetDateDisplay(bytes, '样例.xlsx', input.sheetName)!
  assert.deepEqual(input.rows.slice(1).map(/* 按源表行列格式读显示值，缺少显示格式时保留实际值。 */ ([value], index) => display(index + 2, 0, value) ?? value), [
    '2024/1/3',
    20240105,
    '2024年1月6日',
    '2024年1月7日',
    '2024-13-08',
  ])
  assert.equal(input.rows[3][0], 45297)
})
