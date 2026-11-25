/* global localStorage, getComputedStyle */
// Run build and build-offline first. JX_BROWSER may select a local Chromium executable.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import process from 'node:process'

const browser = await chromium.launch({ headless: true, ...(process.env.JX_BROWSER ? { executablePath: process.env.JX_BROWSER } : {}) })
const entry = new URL('../../../jx-v41-offline.html', import.meta.url).href
const report = []
try {
  for (const [tool, width] of [['attendance', 1885], ['cleaning', 1885], ['statistics', 1885], ['chart', 1885], ['cleaning', 390]]) {
    const context = await browser.newContext({ viewport: { width, height: 940 } })
    await context.addInitScript(/* 预置考勤指引已读以隔离文件导入场景。 */ () => localStorage.setItem('jx:guide:v1:attendance', 'seen'))
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', /* 收集文件导入提示页面的运行异常。 */ e => errors.push(e.message))
    await page.goto(entry + '#/' + tool)
    await page.waitForFunction(/* 等待文件输入恢复可用，再发起下一次导入。 */ () => !document.querySelector('input[type=file]')?.disabled)
    const card = page.locator('.project-controls')
    const idle = await card.boundingBox()
    assert(idle)
    // No empty status row below the project action row before import.
    assert.equal(await card.locator(':scope > .file-task-status').count(), 0)
    const buffer = Buffer.from('\ufeff姓名,日期,时间\r\n' + Array.from({ length: 30000 }, /* 生成重复的合成考勤行，延长导入过程以便核对提示。 */ () => '合成甲,2026-11-07,09:00').join('\r\n'))
    const input = page.getByLabel('选择导入文件', { exact: true })
    await input.setInputFiles({ name: '合成.csv', mimeType: 'text/csv', buffer })
    const cancel = page.locator('.project-actions .file-task-cancel')
    await cancel.waitFor()
    const busy = await card.boundingBox()
    assert.equal(busy.height, idle.height, 'Processing must not add a row')
    const rect = await cancel.boundingBox()
    assert(rect.width < 200 && rect.x + rect.width <= width)
    assert.equal(await cancel.evaluate(/* 读取取消按钮实际呈现的背景色。 */ el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)')
    await cancel.click()
    await page.getByText('操作已取消，原项目保持不变。', { exact: true }).waitFor()
    assert.equal((await card.boundingBox()).height, idle.height)
    if (tool === 'attendance') {
      await input.setInputFiles({ name: '合成.csv', mimeType: 'text/csv', buffer: Buffer.from('姓名,日期,时间\r\n合成甲,2026-11-07,09:00') })
      await page.waitForFunction(/* 等到处理完成后确认文件选择恢复可用。 */ () => !document.querySelector('input[type=file]')?.disabled)
      await page.locator('.project-file-card strong').waitFor()
      const step = page.locator('.attendance-steps button').first()
      await page.mouse.move(width - 1, 939)
      const normal = await step.evaluate(/* 读取当前步骤按钮处理时的背景色。 */ el => getComputedStyle(el).backgroundColor)
      await step.hover()
      assert.equal(await step.evaluate(/* 读取当前步骤操作结束后的背景色。 */ el => getComputedStyle(el).backgroundColor), normal)
      await page.reload()
      await page.getByRole('button', { name: '继续最近项目 →', exact: true }).waitFor()
      assert.equal((await card.boundingBox()).height, idle.height)
    }
    assert.deepEqual(errors, [])
    report.push({ tool, width, idleHeight: idle.height, processingHeight: busy.height, cancelVerified: true, errors })
    await context.close()
  }
  const evidence = new URL('../../../evidence/', import.meta.url)
  await fs.mkdir(evidence, { recursive: true })
  await fs.writeFile(new URL('import-feedback.json', evidence), JSON.stringify(report, null, 2))
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
} finally { await browser.close() }
