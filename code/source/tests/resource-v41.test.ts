import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync } from 'fflate'
import { utils, write } from 'xlsx'
import { checkZipBudget } from '../src/domain/zip-budget.ts'
import { limits, checkFileSize, checkTableShape } from '../src/domain/resource-limits.ts'
import { importWorkbook } from '../src/domain/spreadsheet.ts'
import { runWorker } from '../src/workers/runner.ts'

void test('capacity rules enforce independent dimensions and aggregate cell budget', () => {
  assert.equal(checkTableShape(100001, 19, 'test'), 1900019)
  assert.equal(checkTableShape(2, 256, 'test'), 512)
  assert.equal(checkTableShape(100000, 20, 'test'), 2000000)
  assert.throws(() => checkTableShape(100001, 20, 'test'))
  assert.throws(() => checkTableShape(100002, 1, 'test'))
  assert.throws(() => checkTableShape(2, 257, 'test'))
  checkFileSize(limits.fileBytes)
  assert.throws(() => checkFileSize(limits.fileBytes + 1))
  checkFileSize(limits.packageBytes, true)
  assert.throws(() => checkFileSize(limits.packageBytes + 1, true))
  const book = utils.book_new()
  for (let n = 0; n < 13; n++) utils.book_append_sheet(book, utils.aoa_to_sheet([['head'], ['x']]), 'sheet' + n)
  assert.equal(importWorkbook(new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' })), 'a.xlsx').SheetNames.length, 13)
  utils.book_append_sheet(book, utils.aoa_to_sheet([['x']]), 'extra')
  assert.throws(() => importWorkbook(new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' })), 'a.xlsx'), /13/)
})

void test('ZIP budget rejects declared and forged actual inflation, malformed directories and huge ranges', () => {
  const zip = zipSync({ 'xl/worksheets/sheet1.xml': new TextEncoder().encode('x'.repeat(20000)) })
  checkZipBudget(zip, 20000)
  assert.throws(() => checkZipBudget(zip, 19999), /上限/)
  const forged = zip.slice(), view = new DataView(forged.buffer)
  const end = forged.length - 22, central = view.getUint32(end + 16, true)
  view.setUint32(22, 1, true)
  view.setUint32(central + 24, 1, true)
  assert.throws(() => checkZipBudget(forged), /实际解压/)
  assert.throws(() => checkZipBudget(zip.slice(0, -1)))
  const zip64 = zipSync({ 'xl/worksheets/sheet1.xml': [new Uint8Array([1]), { extra: { 1: new Uint8Array(16) } }] })
  assert.throws(() => checkZipBudget(zip64), /压缩目录无效/)
  const descriptorForgery = zip.slice(), flagsView = new DataView(descriptorForgery.buffer)
  flagsView.setUint16(6, 8, true); flagsView.setUint16(central + 8, 8, true)
  flagsView.setUint32(22, 0x7fffffff, true)
  assert.throws(() => checkZipBudget(descriptorForgery), /压缩目录无效/)
  const book = utils.book_new()
  utils.book_append_sheet(book, { A1: { t: 's', v: 'head' }, '!ref': 'A1:XFD1048576' }, 'huge')
  // Construct sparse XML directly; never ask the writer to iterate an enormous range.
  const malicious = zipSync({
    '[Content_Types].xml': new TextEncoder().encode('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    'xl/workbook.xml': new TextEncoder().encode('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="huge" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': new TextEncoder().encode('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': new TextEncoder().encode('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:XFD1048576"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>head</t></is></c></row></sheetData></worksheet>'),
  })
  assert.throws(() => importWorkbook(malicious, 'malicious.xlsx'), /上限/)
})

void test('worker cancellation and timeout terminate computation and ignore late results', async () => {
  let terminated = 0
  const fake = { postMessage() {}, terminate() { terminated++ }, onmessage: null, onerror: null, onmessageerror: null }
  const controller = new AbortController()
  const pending = runWorker(() => fake as unknown as Worker, {}, controller.signal)
  controller.abort()
  await assert.rejects(pending, /取消/)
  assert.equal(terminated, 1)
  await assert.rejects(runWorker(() => fake as unknown as Worker, {}, undefined, 5), /60 秒/)
  assert.equal(terminated, 2)
  const stopped = new AbortController(); stopped.abort()
  await assert.rejects(runWorker(() => { throw Error('must not start') }, {}, stopped.signal), /取消/)
})
