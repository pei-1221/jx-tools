import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { exportWorksheet, importWorkbook, readWorksheet } from '../src/domain/spreadsheet.ts'

const names = ['清洗输入', '统计输入', '图表输入', '考勤输入']
const fixtures = new URL('../docs/acceptance/d0/', import.meta.url)
const load = (name: string) => readFileSync(new URL(name, fixtures))
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

void test('D0 XLS and XLSX have equal sheet names, cell values and blank positions', () => {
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

void test('D0 CSV preserves Chinese text, spaces and blank remarks', () => {
  const workbook = importWorkbook(load('cleaning.csv'), 'cleaning.csv')
  const rows = readWorksheet(workbook, workbook.SheetNames[0])
  assert.equal(rows.length, 6)
  assert.deepEqual(rows[1], ['T01', ' 甲 ', '保留'])
  assert.deepEqual(rows[3].slice(0, 2), ['T02', ' 乙'])
  assert.ok(rows[3][2] === '' || rows[3][2] === null)
})

void test('new XLSX round-trips D0 values and does not change the input file', () => {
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

void test('empty input and renamed non-workbook files are rejected', () => {
  assert.throws(() => importWorkbook(new Uint8Array(), 'empty.csv'), /文件为空/)
  assert.throws(() => importWorkbook(load('cleaning.csv'), 'renamed.xls'), /有效/)
})
