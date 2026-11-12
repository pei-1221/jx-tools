// Node 24: npm run build && node scripts/build-offline.mjs
// Then set JX_BROWSER to Chrome/Edge executable and run this script.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import { read } from 'xlsx'
import { strFromU8, unzipSync } from 'fflate'
import { createProject } from '../src/domain/project.ts'
import { upgradeReviewState } from '../src/domain/review-state.ts'
import { persistAttendance } from '../src/domain/attendance-project.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
import { packProject } from '../src/domain/project-package.ts'

const rows = [
  ['工号', '001', '姓名', '示例甲', '部门', '合成测试'],
  [7], ['09:00 12:00 14:00 18:00'],
  ['工号', '002', '姓名', '示例乙', '部门', '合成测试'],
  [7], ['09:00 12:00 14:00 18:00'],
]
let project = await upgradeReviewState(createProject(exportWorksheet(rows, '打卡'), '合成考勤.xlsx', 'attendance'), false)
const state = project.modules.attendance
project = persistAttendance(project, { ...state, config: { ...state.config, month: '2026-11' }, workbench: defaultWorkspace(), calculated: true })
const buffer = Buffer.from(await packProject(project))
const browser = await chromium.launch({
  ...(process.env.JX_BROWSER ? { executablePath: process.env.JX_BROWSER } : {}),
  headless: true,
})
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } })
const page = await context.newPage()
page.setDefaultTimeout(20000)
const errors = [], external = []
page.on('pageerror', error => errors.push(error.message))
context.on('request', request => { if (/^https?:/.test(request.url())) external.push(request.url()) })
const button = name => page.getByRole('button', { name, exact: true })
const stored = () => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('jianxu-d1-project', 1)
  request.onerror = () => reject(request.error)
  request.onsuccess = () => {
    const db = request.result
    const get = db.transaction('projects').objectStore('projects').get('latest')
    get.onerror = () => { db.close(); reject(get.error) }
    get.onsuccess = () => { db.close(); resolve(get.result) }
  }
}))
try {
  await page.goto(new URL('../../../jx-v41-offline.html', import.meta.url).href + '#/attendance')
  await button('恢复项目').click()
  await page.getByLabel('选择项目备份文件').setInputFiles({ name: 'synthetic.jx', mimeType: 'application/json', buffer })
  await button('恢复此项目').click()
  await page.getByRole('tab', { name: '月度考勤明细', exact: true }).waitFor()
  await button('查看规则').click()
  await button('两次打卡').click()
  await page.getByRole('switch', { name: '工时不计午休' }).check()
  assert.equal(await page.getByLabel('午休开始', { exact: true }).inputValue(), '12:00')
  assert.equal(await page.getByLabel('午休结束', { exact: true }).inputValue(), '14:00')
  assert.match(await page.locator('.rule-summary-big').innerText(), /7/)
  await page.setViewportSize({ width: 1912, height: 1000 })
  const times = await Promise.all(['上班时间', '下班时间', '午休开始', '午休结束']
    .map((name) => page.getByLabel(name, { exact: true }).boundingBox()))
  assert.ok(times.every((box) => box && Math.abs(box.y - times[0].y) < 2))
  assert.ok(times.every((box, i) => !i || box.x >= times[i - 1].x + times[i - 1].width))
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    assert.ok(await page.getByRole('switch', { name: '工时不计午休' }).isVisible())
    assert.ok(await page.getByLabel('午休结束', { exact: true }).isVisible())
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.getByRole('switch', { name: '工时不计午休' }).uncheck()
  assert.equal(await page.getByLabel('午休开始', { exact: true }).count(), 0)
  assert.match(await page.locator('.rule-summary-big').innerText(), /9/)
  await page.getByRole('switch', { name: '工时不计午休' }).check()
  await button('确认规则，开始核对 →').click()
  await page.getByRole('tab', { name: '月度考勤明细', exact: true }).waitFor()
  const before = await stored()
  await page.getByRole('button', { name: /^示例甲 2026-11-07 上午 / }).click()
  await button('补充记录').click()
  const panel = page.locator('.records-panel')
  await panel.getByLabel('类型', { exact: true }).selectOption('休息日确认')
  assert.equal(await panel.getByLabel('开始时间', { exact: true }).inputValue(), '09:00')
  assert.equal(await panel.getByLabel('结束时间', { exact: true }).inputValue(), '18:00')
  await panel.getByLabel('核实依据／原因', { exact: true }).fill('仅合成数据，核实当天休息')
  await button('预览调整').click()
  assert.match(await panel.innerText(), /按填写范围确认休息/)
  assert.deepEqual((await stored()).modules.attendance.workbench.supplements, [])
  await button('确认保存并更新考勤').click()
  await page.waitForFunction(() => document.body.innerText.includes('已保存，当前员工当日考勤及月度汇总已更新'))
  const after = await stored()
  assert.deepEqual(after.bytes, before.bytes)
  assert.equal(after.modules.attendance.workbench.supplements.length, 1)
  assert.equal(after.modules.attendance.workbench.supplements[0].employee, '001')
  assert.equal(after.modules.attendance.workbench.supplements[0].confirmSchedule, true)
  await page.getByLabel('关闭员工工时详情').click()
  await page.getByRole('button', { name: /^示例甲 2026-11-07 上午 休息$/ }).waitFor()
  await page.getByRole('button', { name: /^示例乙 2026-11-07 上午 .*待核对/ }).waitFor()
  await page.getByRole('tab', { name: '天数统计', exact: true }).click()
  await page.getByRole('columnheader', { name: '出勤天数', exact: true }).waitFor()
  await button('批量处理').click()
  const [download] = await Promise.all([page.waitForEvent('download'), button('导出异常与补充模板').click()])
  const template = await fs.readFile(await download.path())
  const book = read(template, { type: 'buffer' })
  assert.deepEqual(book.SheetNames, ['异常清单', '补充模板', '填写示范'])
  const xml = strFromU8(unzipSync(new Uint8Array(template))['xl/worksheets/sheet2.xml'])
  assert.match(xml, /sqref="F11:F2010"/)
  assert.match(xml, /确认休息/)
  await page.reload()
  await page.getByRole('tab', { name: '天数统计', exact: true }).waitFor()
  assert.deepEqual((await stored()).modules.attendance.workbench.supplements, after.modules.attendance.workbench.supplements)
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  process.stdout.write(JSON.stringify({ browser: browser.version(), passed: ['lunch toggle 9h/7h', 'desktop alignment', 'mobile lunch controls', 'preview without write', 'rest working times', 'atomic save', 'unchanged source', 'employee isolation', 'days tab', 'template dropdown', 'reload persistence'], errors, external }, null, 2) + '\n')
} finally { await browser.close() }
