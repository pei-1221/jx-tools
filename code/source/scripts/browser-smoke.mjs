import { chromium } from 'playwright'
import fs from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
const root = new URL('../', import.meta.url)
const evidence = new URL('../../evidence/', root)
await fs.mkdir(evidence, { recursive: true })
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
const page = await context.newPage()
const errors = [], network = []
page.on('pageerror', /* 收集基本操作流程中的浏览器异常。 */ e => errors.push(e.message))
context.on('request', /* 记录基本操作产生的 HTTP 请求。 */ r => { if (/^https?:/.test(r.url())) network.push(r.url()) })
try {
  await page.goto(new URL('../../jx-v41-offline.html', root).href + '#/cleaning')
  await page.getByLabel('选择导入文件', { exact: true }).setInputFiles({ name: 'security.csv', mimeType: 'text/csv', buffer: Buffer.from('名称,金额\n甲,10\n乙,20') })
  await page.getByText('项目、配置与结果已恢复。', { exact: true }).waitFor()
  await fs.writeFile(new URL('browser-initial.txt', evidence), await page.locator('body').innerText())
  await page.screenshot({ path: fileURLToPath(new URL('edge-cleaning.png', evidence)), fullPage: true })
  process.stdout.write(JSON.stringify({ browser: browser.version(), errors, network, body: (await page.locator('body').innerText()).slice(0, 6000) }, null, 2))
} finally { await browser.close() }
