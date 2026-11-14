/* global window */
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import { setTimeout as delay } from 'node:timers/promises'
import { createSupportServer } from '../server/app.ts'
import { passwordHash, token } from '../server/auth.ts'

const chrome = process.argv.includes('--chrome')
const evidence = new URL(
  `../../../evidence-operations/${chrome ? 'chrome' : 'edge'}/`,
  import.meta.url,
)
await fs.mkdir(evidence, { recursive: true })
const folder = await fs.mkdtemp(join(tmpdir(), 'jx-operations-browser-'))
const probe = createServer()
await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
const port = probe.address().port
await new Promise((resolve) => probe.close(resolve))
const origin = `http://127.0.0.1:${port}`,
  password = token()
const { server, operations } = createSupportServer({
  origin,
  adminUser: 'admin',
  passwordHash: await passwordHash(password),
  dbPath: join(folder, 'support.sqlite'),
  distPath: fileURLToPath(new URL('../dist/', import.meta.url)),
})
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
const browser = await chromium.launch({
  headless: true,
  executablePath: chrome
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
})
const result = {
    browser: browser.version(),
    checks: [],
    errors: [],
    externalRequests: [],
  },
  usage = []
function check(label, pass) {
  result.checks.push({ label, pass })
  assert.ok(pass, label)
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  context.on('page', (page) => {
    page.on('pageerror', (e) => result.errors.push(e.message))
    page.on('request', (r) => {
      if (r.url().endsWith('/api/usage')) usage.push(JSON.parse(r.postData()))
      if (/^https?:/.test(r.url()) && !r.url().startsWith(origin + '/'))
        result.externalRequests.push(r.url())
    })
  })
  const user = await context.newPage()
  await user.goto(origin + '/#/attendance')
  await button(user, '跳过指引').click()
  await button(user, '不同意').click()
  // Trigger the normal visibility flush without waiting ten seconds.
  const flush = () =>
    user.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      })
      document.dispatchEvent(new window.Event('visibilitychange'))
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'visible',
      })
    })
  await flush()
  check('no usage before explicit consent', usage.length === 0)
  await button(user, '使用统计：未同意').click()
  await button(user, '同意统计').click()
  await button(user, '使用统计：已同意').waitFor()
  const received = user.waitForResponse((r) => r.url().endsWith('/api/usage'))
  await flush()
  await received
  check(
    'consented visit recorded',
    usage
      .flatMap((r) => r.events)
      .some((e) => e.operation === 'visit' && e.module === 'attendance'),
  )
  // A broken import follows the real file picker / worker / error UI.
  await user
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'secret-employee.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('姓名\n' + 'x'.repeat(33000)),
    })
  await user
    .getByRole('alert')
    .filter({ hasText: /文本|字符|32767|32,767/ })
    .first()
    .waitFor()
  const failed = user.waitForResponse((r) => r.url().endsWith('/api/usage'))
  await flush()
  await failed
  check(
    'failed import recorded without file or employee text',
    usage
      .flatMap((r) => r.events)
      .some((e) => e.operation === 'import' && e.result === 'failure') &&
      !JSON.stringify(usage).includes('secret-employee'),
  )
  const count = usage.length
  await button(user, '使用统计：已同意').click()
  await button(user, '不同意').click()
  await user.goto(origin + '/#/cleaning')
  await flush()
  check('withdrawal stops later usage', usage.length === count)
  const admin = await context.newPage()
  await admin.goto(origin + '/#/admin')
  await admin.getByLabel('密码', { exact: true }).fill(password)
  await button(admin, '登录').click()
  await admin.getByRole('navigation', { name: '后台导航' }).waitFor()
  await button(admin, '模块使用').click()
  await admin.getByRole('cell', { name: '导入并保存', exact: true }).waitFor()
  check(
    'usage table shows real consented import',
    (await admin.locator('tbody').first().innerText()).includes('考勤核对'),
  )
  await admin.screenshot({
    path: fileURLToPath(new URL('usage-desktop.png', evidence)),
    fullPage: true,
  })
  await button(admin, '异常跟踪').click()
  await admin.getByLabel('处理记录').fill('合成异常处理草稿')
  admin.once('dialog', (d) => d.dismiss())
  await button(admin, '概览').click()
  check(
    'incident draft survives cancelled navigation',
    (await admin.getByLabel('处理记录').inputValue()) === '合成异常处理草稿',
  )
  await admin.getByLabel('处理状态').selectOption('resolved')
  await button(admin, '保存处理').click()
  await admin.waitForFunction(() => document.querySelector('button') !== null)
  await admin.getByLabel('处理记录').waitFor()
  for (
    let i = 0;
    i < 50 && (await operations.incidents())[0]?.status !== 'resolved';
    i++
  )
    await delay(100)
  check(
    'incident saved',
    (await operations.incidents())[0].note === '合成异常处理草稿',
  )
  await button(admin, '公告与开关').click()
  await admin.getByLabel('站点公告').fill('合成上线公告')
  await admin.route('**/api/admin/operations', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: '模拟运营保存失败' }),
        })
      : route.continue(),
  )
  await button(admin, '保存设置').click()
  await admin.getByText('模拟运营保存失败', { exact: true }).waitFor()
  check(
    'failed settings save keeps draft',
    (await admin.getByLabel('站点公告').inputValue()) === '合成上线公告',
  )
  check(
    'failed settings save preserves persisted settings',
    (await operations.settings()).notice === '',
  )
  admin.once('dialog', (d) => d.dismiss())
  await button(admin, '概览').click()
  check(
    'settings draft guards navigation',
    (await admin.getByLabel('站点公告').inputValue()) === '合成上线公告',
  )
  await admin.unroute('**/api/admin/operations')
  await button(admin, '保存设置').click()
  await admin.getByText('已保存', { exact: true }).waitFor()
  check(
    'settings saved',
    (await operations.settings()).notice === '合成上线公告',
  )
  await user.reload()
  await user.getByText('合成上线公告', { exact: true }).waitFor()
  check('public notice follows saved settings', true)
  await admin.setViewportSize({ width: 390, height: 844 })
  await admin.screenshot({
    path: fileURLToPath(new URL('settings-mobile.png', evidence)),
    fullPage: true,
  })
  check(
    'mobile has no page overflow',
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  )
  check('no runtime exceptions', result.errors.length === 0)
  check('no third-party data requests', result.externalRequests.length === 0)
} finally {
  await fs.writeFile(
    new URL('result.json', evidence),
    JSON.stringify(result, null, 2),
  )
  await browser.close()
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  await fs.rm(folder, { recursive: true, force: true })
}
process.stdout.write(JSON.stringify(result, null, 2) + '\n')
