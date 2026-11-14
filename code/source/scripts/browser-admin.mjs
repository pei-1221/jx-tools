/* global window */
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, URLSearchParams } from 'node:url'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import { read } from 'xlsx'
import { createSupportServer } from '../server/app.ts'
import { passwordHash, token } from '../server/auth.ts'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'

const chrome = process.argv.includes('--chrome')
const evidence = new URL(
  `../../../evidence-admin/${chrome ? 'chrome' : 'edge'}/`,
  import.meta.url,
)
await fs.mkdir(evidence, { recursive: true })
const folder = await fs.mkdtemp(join(tmpdir(), 'jx-admin-browser-'))
const probe = createServer()
await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
const port = probe.address().port
await new Promise((resolve) => probe.close(resolve))
const origin = `http://127.0.0.1:${port}`,
  password = token()
const { server, store } = createSupportServer({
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
}
const check = (label, value) => {
  result.checks.push({ label, pass: !!value })
  assert.ok(value, label)
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
try {
  const userContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  const adminContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  for (const context of [userContext, adminContext])
    context.on('page', (page) => {
      page.on('pageerror', (error) => result.errors.push(error.message))
      page.on('request', (request) => {
        if (
          /^https?:/.test(request.url()) &&
          !request.url().startsWith(origin + '/')
        )
          result.externalRequests.push(request.url())
      })
    })
  const user = await userContext.newPage()
  await user.goto(origin + '/#/support')
  await user.getByLabel('标题', { exact: true }).fill('合成反馈：应出勤口径')
  await user
    .getByLabel('问题描述', { exact: true })
    .fill('请核对差异说明。<script>window.injected=true</script>')
  await user.getByText('附上脱敏报表（可选）', { exact: true }).click()
  await user.getByLabel('反馈报表', { exact: true }).setInputFiles({
    name: '合成样例.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(exportWorksheet([['姓名', '工时'], ['=1+1', -12], ['示例员工', 168]], '工时')),
  })
  await user.getByRole('button', { name: '移除报表' }).waitFor()
  check(
    'worker report preview',
    await user.getByText('=1+1', { exact: true }).isVisible(),
  )
  await user.evaluate(() => window.scrollTo(0, 0))
  await user.screenshot({
    path: fileURLToPath(new URL('feedback-desktop.png', evidence)),
    fullPage: true,
  })
  await user.getByRole('checkbox').check()
  await button(user, '提交反馈').click()
  await user.getByRole('heading', { name: '反馈已提交' }).waitFor()
  const id = store.list(new URLSearchParams()).rows[0].id
  check('explicit feedback submitted once', store.dashboard().total === 1)
  check(
    'anonymous cannot read admin records',
    (await userContext.request.get(origin + '/api/admin/tickets')).status() ===
      401,
  )

  const admin = await adminContext.newPage()
  await admin.goto(origin + '/#/admin')
  await admin.getByLabel('密码', { exact: true }).fill(password)
  await button(admin, '登录').click()
  await admin.getByRole('navigation', { name: '后台导航' }).waitFor()
  await admin.getByText('反馈总量', { exact: true }).waitFor()
  await admin.evaluate(() => window.scrollTo(0, 0))
  await admin.screenshot({
    path: fileURLToPath(new URL('overview-desktop.png', evidence)),
    fullPage: true,
  })
  await button(admin, '反馈与困难').click()
  await button(admin, '查看详情').click()
  await admin.getByLabel('负责人', { exact: true }).fill('验收管理员')
  await admin.getByLabel('状态', { exact: true }).selectOption('progress')
  await admin
    .getByLabel('用户可见答复', { exact: true })
    .fill('应出勤按固定规则计算，差异在说明列核对。')
  await admin
    .getByLabel('内部记录', { exact: true })
    .fill('内部记录不向反馈人公开')
  await admin.route('**/api/admin/tickets/' + id, (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: '模拟保存失败' }),
        })
      : route.continue(),
  )
  await button(admin, '保存处理结果').click()
  await admin.getByText('模拟保存失败', { exact: true }).waitFor()
  check(
    'failed save keeps draft',
    (await admin.getByLabel('负责人', { exact: true }).inputValue()) ===
      '验收管理员',
  )
  check(
    'failed save preserves stored record',
    store.detail(id, 'test').ticket.revision === 0,
  )
  await admin.unroute('**/api/admin/tickets/' + id)
  await button(admin, '保存处理结果').click()
  await admin.getByText('处理结果已保存。', { exact: true }).waitFor()
  check(
    'successful save updates once',
    store.detail(id, 'test').ticket.revision === 1,
  )
  check(
    'React displays input as text',
    await admin.evaluate(() => window.injected === undefined),
  )

  await admin.getByLabel('内部记录', { exact: true }).fill('未保存草稿')
  const navigationDialog = admin.waitForEvent('dialog')
  admin.once('dialog', (dialog) => dialog.dismiss())
  await button(admin, '概览').click()
  await navigationDialog
  check(
    'navigation cancel retains draft',
    (await admin.getByLabel('内部记录', { exact: true }).inputValue()) ===
      '未保存草稿',
  )
  store.update(
    id,
    {
      revision: 1,
      status: 'resolved',
      priority: 'normal',
      owner: '另一页面',
      tags: '',
      reply: '已核对：应出勤固定，差异请见说明列。',
      note: '并发模拟',
    },
    'test',
  )
  await button(admin, '保存处理结果').click()
  await admin.getByText(/其他页面已更新此反馈/).waitFor()
  check(
    'conflict retains draft',
    (await admin.getByLabel('内部记录', { exact: true }).inputValue()) ===
      '未保存草稿',
  )
  admin.once('dialog', (dialog) => dialog.accept())
  await button(admin, '重新读取').click()
  await admin.waitForFunction(() =>
    document.querySelector('textarea')?.value.includes('已核对'),
  )
  check(
    'explicit reload sees latest',
    (await admin.getByLabel('负责人', { exact: true }).inputValue()) ===
      '另一页面',
  )
  await admin.getByLabel('内部记录', { exact: true }).fill('会话到期后继续保存')
  await adminContext.clearCookies()
  await button(admin, '保存处理结果').click()
  await admin.getByRole('heading', { name: '重新登录', exact: true }).waitFor()
  check(
    'session expiry preserves draft',
    (await admin.getByLabel('内部记录', { exact: true }).inputValue()) ===
      '会话到期后继续保存',
  )
  await admin.getByLabel('登录密码', { exact: true }).fill(password)
  await button(admin, '重新登录并继续').click()
  await admin
    .getByRole('heading', { name: '重新登录', exact: true })
    .waitFor({ state: 'hidden' })
  await button(admin, '保存处理结果').click()
  await admin.getByText('处理结果已保存。', { exact: true }).waitFor()
  check(
    'reauthenticated save succeeds',
    store.detail(id, 'test').ticket.revision === 3,
  )
  await admin.getByRole('tab', { name: '报表数据' }).click()
  const downloadPromise = admin.waitForEvent('download')
  await button(admin, '下载 XLSX').click()
  const download = await downloadPromise
  const workbook = read(await fs.readFile(await download.path()), {
    type: 'buffer',
  })
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  check(
    'report export retains formula-like text as a string',
    sheet.A2.v === '=1+1' && sheet.A2.t === 's' && !sheet.A2.f,
  )
  check(
    'report export retains negative numbers',
    sheet.B2.v === -12 && sheet.B2.t === 'n',
  )
  await admin.evaluate(() => window.scrollTo(0, 0))
  await admin.screenshot({
    path: fileURLToPath(new URL('detail-desktop.png', evidence)),
    fullPage: true,
  })
  await admin.setViewportSize({ width: 390, height: 844 })
  await admin.evaluate(() => window.scrollTo(0, 0))
  await admin.screenshot({
    path: fileURLToPath(new URL('detail-mobile.png', evidence)),
    fullPage: true,
  })
  check(
    'mobile page has no horizontal overflow',
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  )
  await button(user, '查看进度').click()
  await user
    .getByText('已核对：应出勤固定，差异请见说明列。', { exact: true })
    .waitFor()
  check(
    'receipt reveals only public reply',
    !(await user.locator('body').innerText()).includes(
      '内部记录不向反馈人公开',
    ),
  )
  await button(admin, '退出登录').click()
  await button(admin, '登录').waitFor()
  check(
    'logout revokes admin access',
    (await adminContext.request.get(origin + '/api/admin/tickets')).status() ===
      401,
  )
  check('no runtime exceptions', result.errors.length === 0)
  check('no third-party requests', result.externalRequests.length === 0)
  await userContext.close()
  await adminContext.close()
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
