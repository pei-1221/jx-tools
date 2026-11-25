import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { exportWorksheet, importWorkbook, readWorksheet } from '../src/domain/spreadsheet.ts'

const names = ['清洗输入', '统计输入', '图表输入', '考勤输入']
const fixtures = new URL('../docs/acceptance/d0/', import.meta.url)
/** 从固定验收样例目录读取原始文件字节。 */
const load = (name: string) => readFileSync(new URL(name, fixtures))
/** 计算输入摘要以检查导入导出没有改写原文件。 */
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

void test('D0 XLS and XLSX have equal sheet names, cell values and blank positions', /* 比较旧版与新版 Excel 样例的表名、值和空白位置。 */ () => {
  const xlsName = 'jx-d0-inputs.xls'
  const xlsBytes = load(xlsName)
  const xlsx = importWorkbook(load('jx-d0-inputs.xlsx'), 'jx-d0-inputs.xlsx')
  const xls = importWorkbook(xlsBytes, xlsName)
  assert.deepEqual(xls.SheetNames, names)
  assert.deepEqual(xlsx.SheetNames, names)
  for (const name of names) {
    assert.deepEqual(readWorksheet(xls, name), readWorksheet(xlsx, name))
  }
  assert.equal(hash(xlsBytes), '834f75f2afb710c67421340a12125b4926d5bd513f5a5cea5bffd6f89f823745')
  assert.equal(hash(load(xlsName)), hash(xlsBytes))
})

void test('D0 CSV preserves Chinese text, spaces and blank remarks', /* CSV 读取保留中文、空格和空白备注。 */ () => {
  const workbook = importWorkbook(load('cleaning.csv'), 'cleaning.csv')
  const rows = readWorksheet(workbook, workbook.SheetNames[0])
  assert.equal(rows.length, 6)
  assert.deepEqual(rows[1], ['T01', ' 甲 ', '保留'])
  assert.deepEqual(rows[3].slice(0, 2), ['T02', ' 乙'])
  assert.ok(rows[3][2] === '' || rows[3][2] === null)
})

void test('new XLSX round-trips D0 values and does not change the input file', /* 另存工作簿后重新读取核对数值，原文件不得变化。 */ () => {
  const name = 'jx-d0-inputs.xlsx'
  const bytes = load(name)
  const before = hash(bytes)
  const workbook = importWorkbook(bytes, name)
  for (const sheet of names) {
    const rows = readWorksheet(workbook, sheet)
    const output = importWorkbook(exportWorksheet(rows, sheet), 'export.xlsx')
    assert.deepEqual(output.SheetNames, [sheet])
    assert.deepEqual(readWorksheet(output, sheet), rows)
  }
  assert.equal(hash(bytes), before)
  assert.equal(hash(load(name)), before)
})

void test('empty input and renamed non-workbook files are rejected', /* 空文件及改了扩展名的非工作簿均应拒绝。 */ () => {
  assert.throws(/* 用空文件或扩展名与内容不符的文件测试导入拦截。 */ () => importWorkbook(new Uint8Array(), 'empty.csv'), /文件为空/)
  assert.throws(/* 用空文件或扩展名与内容不符的文件测试导入拦截。 */ () => importWorkbook(load('cleaning.csv'), 'renamed.xls'), /有效/)
})
