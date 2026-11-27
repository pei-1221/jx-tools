/* global HTMLSelectElement, HTMLInputElement, Event, innerWidth, innerHeight, scrollY, scrollBy */
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import XLSX from 'xlsx'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = resolve(process.env.JX_ROSTER_SHOTS || join(root, 'src/attendance/help-shots'))
const temp = await mkdtemp(join(tmpdir(), 'jx-roster-help-'))
const month = '2026-11'
const monday = 1 + (8 - new Date(month + '-01T00:00:00Z').getUTCDay()) % 7
const day = offset => month + '-' + String(monday + offset).padStart(2, '0')
const clock = minutes => [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, '0')).join(':')
const start = 9 * 60
const employees = Array.from({ length: 2 }, (_, index) => {
  const suffix = String(index + 1).padStart(2, '0')
  return { id: 'DEMO-' + suffix, name: '演示员工' + suffix, department: '示例部门' + suffix }
})
const fileName = 'DEMO-演示打卡.xlsx'

function demoWorkbook() {
  const rows = [['工号', '部门', '日期', '打卡时间', '员工姓名']]
  for (const [index, employee] of employees.entries()) {
    for (const minute of [start - index * 60, start + 9 * 60]) {
      rows.push([employee.id, employee.department, day(0), clock(minute), employee.name])
    }
  }
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'DEMO')
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
}

async function freePort() {
  const socket = createServer()
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve) })
  const port = socket.address().port
  await new Promise(resolve => socket.close(resolve))
  return port
}

async function until(label, read) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const value = await read()
    if (value) return value
    await pause(100)
  }
  throw Error('未就绪：' + label)
}

/** 与隔离的本机浏览器页通信，保留真实应用的选项、模态窗口与布局。 */
async function connect(port, origin) {
  const target = await until('本机浏览器', async () => {
    const response = await globalThis.fetch('http://127.0.0.1:' + port + '/json/list').catch(() => null)
    return response?.ok && (await response.json()).find(t => t.type === 'page' && t.url.startsWith(origin + '/'))
  })
  const socket = new globalThis.WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let next = 0
  const pending = new Map()
  socket.onmessage = event => {
    const message = JSON.parse(event.data)
    const operation = pending.get(message.id)
    if (!operation) return
    pending.delete(message.id)
    if (message.error) operation.reject(Error(message.error.message))
    else operation.resolve(message.result)
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (fn, ...args) => {
    const expression = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')'
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }
  socket.onclose = () => {
    for (const { reject } of pending.values()) reject(Error('本机浏览器已关闭'))
    pending.clear()
  }
  return { send, evaluate, close: () => socket.close() }
}

let service, browser, tab
try {
  const servicePort = await freePort()
  const origin = 'http://127.0.0.1:' + servicePort
  const email = 'demo-' + randomUUID() + '@example.test'
  service = spawn(process.execPath, [
    join(root, 'server/user-account/acceptance.ts'), resolve(process.env.JX_ROSTER_BUILD || join(root, 'dist')),
    join(temp, 'account'), resolve(root, '../../docs/account')
  ], { env: { ...process.env, JX_TRIAL_PORT: String(servicePort) }, stdio: ['ignore', 'pipe', 'inherit'] })
  let ready = false, code = ''
  service.stdout.on('data', bytes => {
    const line = bytes.toString()
    if (line.includes(origin)) ready = true
    if (line.includes(email)) code = line.match(/\b\d{6}\b/)?.[0] || ''
  })
  await until('本机验收服务', () => ready)
  const browserPort = await freePort()
  browser = spawn(process.env.JX_BROWSER_PATH || chromium.executablePath(), [
    '--headless', '--disable-dev-shm-usage', '--disable-background-networking',
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + browserPort,
    '--user-data-dir=' + join(temp, 'browser'), '--window-size=1440,1072', origin + '/#/services'
  ], { stdio: 'ignore' })
  let launchError
  browser.once('error', error => { launchError = error })
  tab = await connect(browserPort, origin).catch(error => { throw launchError || error })
  const { send, evaluate } = tab
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1072, deviceScaleFactor: 1, mobile: false })
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'localStorage.setItem("jx:guide:v1:attendance","seen")' })
  await send('Page.navigate', { url: origin + '/#/services' })
  const seen = selector => evaluate(s => !!document.querySelector(s)?.getClientRects().length, selector)
  const wait = selector => until(selector, () => seen(selector))

  async function control(kind, name, value) {
    await until(name, () => evaluate((kind, name, value) => {
      const visible = node => node.getClientRects().length && !node.disabled
      const root = [...document.querySelectorAll('dialog[open], [role=dialog]')].filter(visible).pop() || document
      let element
      if (kind === 'button') element = [...root.querySelectorAll('button')].find(b => visible(b) && b.textContent.trim() === name)
      if (kind === 'label') element = [...root.querySelectorAll('label')].find(l => visible(l) && l.firstChild?.textContent.trim() === name)?.control
      if (kind === 'department') element = [...root.querySelectorAll('.jx-scope-options label')].find(l => l.textContent.trim() === name)?.querySelector('input')
      if (kind === 'selector') element = root.querySelector(name)
      if (!element || !visible(element)) return false
      if (value === null) { element.click(); return true }
      const prototype = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value)
      element.dispatchEvent(new Event('input', { bubbles: true }))
      element.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    }, kind, name, value ?? null))
  }
  const click = name => control('button', name)
  const choose = (label, value) => control('label', label, value)
  async function type(selector, value) {
    await wait(selector)
    await evaluate(s => document.querySelector(s).focus(), selector)
    await send('Input.insertText', { text: value })
  }
  async function selectDepartment(index) {
    await control('selector', '.jx-scope-trigger')
    await control('department', employees[index].department)
    await click('完成选择')
  }
  const shots = []
  const browserVersion = await evaluate(() => globalThis.navigator.userAgent)
  async function shot(id, selector, targets) {
    await wait(selector)
    await evaluate(() => {
      if (!document.querySelector('dialog[open]')) {
        document.querySelector('.roster-settings').scrollIntoView({ block: 'start' })
        scrollBy(0, -84)
      }
    })
    const clip = await evaluate((s, targets) => {
      const root = document.querySelector(s).closest('dialog[open]') || document.body
      for (const target of targets) {
        const rect = document.querySelector(target).getBoundingClientRect()
        if (!rect.width || rect.left < 0 || rect.right > innerWidth + 1 || rect.top < 72 || rect.bottom > innerHeight) throw Error('截图目标越界：' + target)
        const mark = document.createElement('div')
        mark.dataset.helpMark = 'true'
        Object.assign(mark.style, { position: 'fixed', pointerEvents: 'none', boxSizing: 'border-box',
          left: rect.left - 2 + 'px', top: rect.top - 2 + 'px', width: rect.width + 4 + 'px', height: rect.height + 4 + 'px',
          border: '2px solid #ce3535', zIndex: '2147483647' })
        root.append(mark)
      }
      return { x: 0, y: scrollY + 72, width: 1440, height: 1000, scale: 1 }
    }, selector, targets)
    try {
      const result = await send('Page.captureScreenshot', { format: 'png', clip })
      const bytes = Buffer.from(result.data, 'base64')
      assert.equal(bytes.readUInt32BE(16), 1440)
      assert.equal(bytes.readUInt32BE(20), 1000)
      await writeFile(join(temp, id + '.png'), bytes)
      shots.push({ id, selector, viewport: { width: 1440, height: 1000 },
        source: 'scripts/capture-roster-help.mjs，本机验收构建，按序号生成的 DEMO 数据',
        browser: browserVersion, capturedAt: new Date().toISOString(), sha256: createHash('sha256').update(bytes).digest('hex') })
    } finally {
      await evaluate(() => document.querySelectorAll('[data-help-mark]').forEach(mark => mark.remove()))
    }
  }

  await until('去试用', () => evaluate(() => {
    const button = [...document.querySelectorAll('button')].find(b => b.textContent.includes('去试用'))
    if (button) button.click()
    return !!button
  }))
  await click('登录试用')
  await type('#login-email', email)
  await control('selector', 'input[type=checkbox]')
  await click('获取验证码')
  await type('[autocomplete=one-time-code]', await until('本机示例验证码', () => code))
  await click('登录')
  await until('示例账号已登录', () => evaluate(() => document.body.innerText.includes('我的权益')))
  await send('Page.navigate', { url: origin + '/#/attendance?reuse=1' })
  const fileInput = 'input[type=file][aria-label="选择导入文件"]'
  await until('导入文件', () => evaluate(s => !!document.querySelector(s), fileInput))
  await writeFile(join(temp, fileName), demoWorkbook())
  const { root: documentNode } = await send('DOM.getDocument')
  const { nodeId } = await send('DOM.querySelector', { nodeId: documentNode.nodeId, selector: fileInput })
  await send('DOM.setFileInputFiles', { nodeId, files: [join(temp, fileName)] })
  await control('selector', '.month-picker input', month)
  await click('下一步：确认规则')

  await click('新增规则')
  await selectDepartment(1)
  await choose('安排方式', 'week')
  await choose('重复日期', '1')
  await choose('上班时间', clock(start - 60))
  const editor = '.roster-editor-dialog[open]'
  await shot('roster-rule', editor, [editor + ' .shift-times', editor + ' .actions button:first-child'])
  await click('保存规则')

  await click('新增规则')
  await selectDepartment(1)
  await choose('安排方式', 'transfer')
  for (const [label, offset] of [['调出日期', 4], ['调入日期', 5]]) await control('selector', '[aria-label="' + label + '"]', day(offset))
  await wait(editor + ' [type=submit]:enabled')
  await shot('roster-transfer', '.st-transfer-editor[open]', ['[aria-label="调出日期"]', '[aria-label="调入日期"]'])
  await click('保存规则')

  await click('新增规则')
  await selectDepartment(0)
  await choose('安排方式', 'date')
  await control('label', '指定日期')
  await control('selector', '.rule-calendar-grid [aria-label="' + day(8) + '"]')
  await click('完成选择')
  await choose('当天安排', 'rest')
  await shot('roster-date', editor + ' .jx-day-arrangement', [editor + ' .jx-scope-field:nth-child(3) button', editor + ' .jx-day-arrangement select'])
  await click('保存规则')
  await until('返回清单', async () => !await seen(editor))
  await shot('roster-preview', '.roster-settings .rr-list', ['.roster-settings-head button:last-child', '.rr-group .rr-actions button:nth-child(2)', '.rr-group:nth-of-type(2) summary strong'])

  await click('排班方案')
  await click('保存当前规则')
  await control('selector', '.rp-save input', '示例部门周一早班')
  await shot('roster-plan-save', '.roster-plans[open] .rp-save', ['.rp-save input', '.rp-footer button:last-child'])
  await click('保存方案')
  await wait('.rp-list [aria-pressed=true]')
  await shot('roster-plan-apply', '.roster-plans[open] .rp-detail', ['.rp-list button', '.rp-footer button:last-child'])
  await click('套用到本月')
  await until('方案已套用', async () => !await seen('.roster-plans[open]'))

  // 模拟旧项目的同级重复安排。仅写本次隔离示例账号中刚导入的 DEMO 文件。
  await evaluate(async (expectedName, otherStart) => {
    const read = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
    })
    const db = await read(indexedDB.open('jianxu-d1-project', 1))
    try {
      const transaction = db.transaction('projects', 'readwrite')
      const store = transaction.objectStore('projects')
      const { owner } = await read(store.get('active-workspace'))
      if (!owner) throw Error('示例账号未登录')
      const key = ['account', owner, 'latest'], project = await read(store.get(key))
      if (project?.fileName !== expectedName) throw Error('当前项目不是本次生成的示例项目')
      const adjustments = project.modules.attendance.workbench.roster.plan.adjustments
      const week = adjustments.find(a => a.period === 'week')
      if (!week) throw Error('缺少已保存的每周示例')
      adjustments.push({ ...week, start: otherStart })
      project.revision++
      store.put(project, key)
      await new Promise((resolve, reject) => {
        transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error)
      })
    } finally { db.close() }
  }, fileName, clock(start - 30))
  await send('Page.reload', { ignoreCache: true })
  await click('继续最近项目 →')
  await click('下一步：确认规则')
  await control('selector', '.roster-warn button')
  if (!await seen(editor)) await click('定位并修改')
  await shot('roster-resolve', editor + ' [aria-label="采用的安排"]', [editor + ' [aria-label="采用的安排"]'])

  // 所有画面均成功后写入，保留通用截图清单中的原有记录。
  const manifestPath = join(output, 'manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  const ids = new Set(shots.map(shot => shot.id))
  assert.equal(ids.size, 7)
  manifest.captured = [...manifest.captured.filter(shot => !ids.has(shot.id)), ...shots]
  for (const { id } of shots) await writeFile(join(output, id + '.png'), await readFile(join(temp, id + '.png')))
  const pendingManifest = manifestPath + '.' + randomUUID()
  await writeFile(pendingManifest, JSON.stringify(manifest, null, 2) + '\n')
  await rename(pendingManifest, manifestPath)
  process.stdout.write('已生成 ' + shots.length + ' 张排班帮助截图。\n')
} finally {
  tab?.close()
  browser?.kill()
  service?.kill()
  await rm(temp, { recursive: true, force: true, maxRetries: 3 })
}
