/* global window, Event, localStorage */
// Build + build-offline first. Uses only synthetic attendance data and a temporary browser context.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
const browser = await chromium.launch({ headless: true, ...(process.env.JX_BROWSER ? { executablePath: process.env.JX_BROWSER } : {}) })
const url = new URL('../../../jx-v41-offline.html', import.meta.url).href + '#/attendance'
const rows = [['工号', '001', '姓名', '示例甲', '部门', '合成测试'], [7], ['09:00 12:00 14:00 18:00']]
const buffer = Buffer.from(exportWorksheet(rows, '打卡'))
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const page = await context.newPage()
const errors = [], network = []
page.on('pageerror', /* 收集指引运行时的浏览器错误。 */ e => errors.push(e.message))
page.on('request', /* 记录界面操作期间产生的 HTTP 请求。 */ r => { if (/^https?:/.test(r.url())) network.push(r.url()) })
const tour = page.locator('.attendance-tour-card')
/** 在指引弹层中执行跳过，以测试退出和再次访问。 */
const skip = async () => { await tour.getByRole('button', { name: '跳过指引' }).click() }
/** 重新触发首次使用指引，并等待它变为可见。 */
const replay = async () => {
  await page.evaluate(/* 在页面上下文发送项目约定的指引重播事件。 */ () => window.dispatchEvent(new Event('jx-attendance-tour')))
  await tour.waitFor()
}
/** 逐步点击指引并核对每步的位置和屏幕可见性。 */
async function allSteps() {
  for (let n = 0; n < 15; n++) {
    const rect = await tour.boundingBox()
    assert.ok(rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 1441 && rect.y + rect.height <= 1001)
    const next = tour.getByRole('button', { name: '下一步 →', exact: true })
    if (await next.count()) await next.click()
    else { await tour.getByRole('button', { name: /完成指引|开始操作/ }).click(); return }
  }
  assert.fail('tour did not terminate')
}
try {
  await page.goto(url)
  await tour.waitFor()
  await skip()
  await page.reload()
  await page.getByRole('button', { name: '选择文件', exact: true }).waitFor()
  assert.equal(await tour.count(), 0)
  await page.getByLabel('选择导入文件').setInputFiles({ name: '合成.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer })
  await tour.waitFor()
  await allSteps()
  await page.locator('input[type="month"]').fill('2026-11')
  await page.getByRole('button', { name: '下一步：确认规则', exact: true }).click()
  await tour.waitFor()
  await allSteps()
  await page.getByRole('button', { name: '确认规则，开始核对 →', exact: true }).click()
  await tour.waitFor()
  await allSteps()
  for (const name of ['天数统计', '工时表', '月度考勤明细']) {
    await page.getByRole('tab', { name, exact: true }).click()
    await replay()
    await allSteps()
  }
  await page.getByRole('button', { name: '查看员工逐日明细', exact: false }).click()
  await tour.waitFor()
  await skip()
  await page.getByRole('button', { name: '补充记录', exact: true }).click()
  await tour.waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('dialog.hours-drawer[open]').count(), 1)
  await replay()
  await allSteps()
  await page.getByLabel('关闭员工工时详情').click()
  await page.getByRole('button', { name: '批量处理', exact: false }).click()
  await tour.waitFor()
  await allSteps()
  await page.getByRole('button', { name: '预览报表', exact: true }).click()
  await tour.waitFor()
  await allSteps()
  await page.reload()
  assert.equal(await tour.count(), 0)
  const old = await browser.newContext()
  await old.addInitScript(/* 模拟旧用户已经阅读过考勤指引的本地记录。 */ () => localStorage.setItem('jx:guide:v1:attendance', 'seen'))
  const oldPage = await old.newPage()
  await oldPage.goto(url)
  await oldPage.getByRole('button', { name: '选择文件', exact: true }).waitFor()
  assert.equal(await oldPage.locator('.attendance-tour-card').count(), 0)
  await old.close()
  assert.deepEqual(errors, [])
  assert.deepEqual(network, [])
  process.stdout.write('PASS: first use, dismissal, replay, real stages, dialog Escape isolation, legacy preference, offline\n')
} finally { await browser.close() }
