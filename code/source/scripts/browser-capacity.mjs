import { chromium } from 'playwright'
import fs from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import assert from 'node:assert/strict'
import { read, utils } from 'xlsx'
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const page = await context.newPage()
page.setDefaultTimeout(90000)
const outside = [], errors = []
context.on('request', /* 记录容量验收期间出现的联网请求。 */ r => { if (/^https?:/.test(r.url())) outside.push(r.url()) })
page.on('pageerror', /* 记录大表处理时浏览器报告的错误。 */ e => errors.push(e.message))
const start = Date.now()
try {
  await page.goto(new URL('../../../jx-v41-offline.html', import.meta.url).href + '#/statistics')
  const csv = Array.from({ length: 20 }, /* 按列号生成独立列名，构造宽表输入。 */ (_, i) => 'col' + i).join(',') + '\n' + Array(99999).fill(['g', ...Array(19).fill('1')].join(',')).join('\n')
  await page.getByLabel('选择导入文件', { exact: true }).setInputFiles({ name: '2000000-cells.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByText('项目、配置与结果已恢复。', { exact: true }).waitFor()
  const importedMs = Date.now() - start
  await page.getByRole('combobox', { name: /分组列/ }).selectOption('0')
  await page.getByRole('combobox', { name: /金额列/ }).selectOption('1')
  await page.getByRole('button', { name: '计算汇总', exact: true }).click()
  await page.getByRole('button', { name: '导出汇总为 XLSX', exact: true }).waitFor()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出汇总为 XLSX', exact: true }).click()])
  const book = read(await fs.readFile(await file.path()), { type: 'buffer' })
  const rows = utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 })
  assert.deepEqual(rows[1], ['g', 99999, 99999])
  assert.deepEqual(errors, []); assert.deepEqual(outside, [])
  const memory = await page.evaluate(/* 浏览器支持时采样已用堆内存及堆上限。 */ () => performance.memory ? { usedJSHeapSize: performance.memory.usedJSHeapSize, jsHeapSizeLimit: performance.memory.jsHeapSizeLimit } : null)
  const result = { browser: browser.version(), cells: 2000000, importedMs, totalMs: Date.now() - start, memory, result: rows, errors, outside }
  await fs.writeFile(new URL('../../../evidence/browser-capacity.json', import.meta.url), JSON.stringify(result, null, 2))
  process.stdout.write(JSON.stringify(result, null, 2))
} finally { await browser.close() }
