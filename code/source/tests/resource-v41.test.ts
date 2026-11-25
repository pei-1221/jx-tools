import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync } from 'fflate'
import { utils, write } from 'xlsx'
import { checkZipBudget } from '../src/domain/zip-budget.ts'
import { limits, checkFileSize, checkTableShape } from '../src/domain/resource-limits.ts'
import { importWorkbook } from '../src/domain/spreadsheet.ts'
import { runWorker } from '../src/workers/runner.ts'

void test('capacity rules enforce independent dimensions and aggregate cell budget', /* 容量限制分别检查各维度和合计单元格数。 */ () => {
  assert.equal(checkTableShape(100001, 19, 'test'), 1900019)
  assert.equal(checkTableShape(2, 256, 'test'), 512)
  assert.equal(checkTableShape(100000, 20, 'test'), 2000000)
  assert.throws(/* 构造超出行数、列数或总单元格预算的形状，验证限制。 */ () => checkTableShape(100001, 20, 'test'))
  assert.throws(/* 构造超出行数、列数或总单元格预算的形状，验证限制。 */ () => checkTableShape(100002, 1, 'test'))
  assert.throws(/* 构造超出行数、列数或总单元格预算的形状，验证限制。 */ () => checkTableShape(2, 257, 'test'))
  checkFileSize(limits.fileBytes)
  assert.throws(/* 文件或项目包比各自上限多一个字节时即应拒绝。 */ () => checkFileSize(limits.fileBytes + 1))
  checkFileSize(limits.packageBytes, true)
  assert.throws(/* 文件或项目包比各自上限多一个字节时即应拒绝。 */ () => checkFileSize(limits.packageBytes + 1, true))
  const book = utils.book_new()
  for (let n = 0; n < 13; n++) utils.book_append_sheet(book, utils.aoa_to_sheet([['head'], ['x']]), 'sheet' + n)
  assert.equal(importWorkbook(new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' })), 'a.xlsx').SheetNames.length, 13)
  utils.book_append_sheet(book, utils.aoa_to_sheet([['x']]), 'extra')
  assert.throws(/* 工作簿尺寸违反容量规则时，在导入阶段停止。 */ () => importWorkbook(new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' })), 'a.xlsx'), /13/)
})

void test('ZIP budget rejects declared and forged actual inflation, malformed directories and huge ranges', /* 校验压缩展开预算，包括声明值、实际展开、畸形目录及异常范围。 */ () => {
  const zip = zipSync({ 'xl/worksheets/sheet1.xml': new TextEncoder().encode('x'.repeat(20000)) })
  checkZipBudget(zip, 20000)
  assert.throws(/* 声明展开体积超过给定预算时拒绝继续。 */ () => checkZipBudget(zip, 19999), /上限/)
  const forged = zip.slice(), view = new DataView(forged.buffer)
  const end = forged.length - 22, central = view.getUint32(end + 16, true)
  view.setUint32(22, 1, true)
  view.setUint32(central + 24, 1, true)
  assert.throws(/* 声明值与实际展开数据不一致时拒绝解析。 */ () => checkZipBudget(forged), /实际解压/)
  assert.throws(/* 缺少完整目录结尾的压缩包不得通过预检。 */ () => checkZipBudget(zip.slice(0, -1)))
  const zip64 = zipSync({ 'xl/worksheets/sheet1.xml': [new Uint8Array([1]), { extra: { 1: new Uint8Array(16) } }] })
  assert.throws(/* 以不受支持的 ZIP64 结构验证拒绝处理。 */ () => checkZipBudget(zip64), /压缩目录无效/)
  const descriptorForgery = zip.slice(), flagsView = new DataView(descriptorForgery.buffer)
  flagsView.setUint16(6, 8, true); flagsView.setUint16(central + 8, 8, true)
  flagsView.setUint32(22, 0x7fffffff, true)
  assert.throws(/* 压缩数据描述符与实际内容不一致应报错。 */ () => checkZipBudget(descriptorForgery), /压缩目录无效/)
  const book = utils.book_new()
  utils.book_append_sheet(book, { A1: { t: 's', v: 'head' }, '!ref': 'A1:XFD1048576' }, 'huge')
  // Construct sparse XML directly; never ask the writer to iterate an enormous range.
  const malicious = zipSync({
    '[Content_Types].xml': new TextEncoder().encode('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    'xl/workbook.xml': new TextEncoder().encode('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="huge" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': new TextEncoder().encode('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': new TextEncoder().encode('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:XFD1048576"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>head</t></is></c></row></sheetData></worksheet>'),
  })
  assert.throws(/* 工作表范围异常时在导入器中拦截。 */ () => importWorkbook(malicious, 'malicious.xlsx'), /上限/)
})

void test('worker cancellation and timeout terminate computation and ignore late results', /* 取消或超时应终止工作线程，并忽略迟到结果。 */ async () => {
  let terminated = 0
  const fake = { /* 测试替身忽略发给线程的数据，便于验证取消和超时。 */ postMessage() {}, /* 记录线程被终止的次数以检查资源清理。 */ terminate() { terminated++ }, onmessage: null, onerror: null, onmessageerror: null }
  const controller = new AbortController()
  const pending = runWorker(/* 提供可观测终止行为的线程替身。 */ () => fake as unknown as Worker, {}, controller.signal)
  controller.abort()
  await assert.rejects(pending, /取消/)
  assert.equal(terminated, 1)
  await assert.rejects(runWorker(/* 提供可观测终止行为的线程替身。 */ () => fake as unknown as Worker, {}, undefined, 5), /60 秒/)
  assert.equal(terminated, 2)
  const stopped = new AbortController(); stopped.abort()
  await assert.rejects(runWorker(/* 已取消的任务不应再创建线程，如调用即使测试失败。 */ () => { throw Error('must not start') }, {}, stopped.signal), /取消/)
})
