import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import http from 'node:http'
import { read } from 'xlsx'
const root = new URL('../', import.meta.url)
const evidence = new URL('../../evidence/', root)
await fs.mkdir(evidence, { recursive: true })
const server = http.createServer(/* 在回环测试服务器提供受目录边界约束的构建文件。 */ async (request, response) => {
  try {
    const name = new URL(request.url, 'http://localhost').pathname
    if (name.includes('..')) { response.writeHead(400); response.end(); return }
    const url = new URL('dist/' + (name === '/' ? 'index.html' : name.slice(1)), root)
    const bytes = await fs.readFile(url)
    response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' blob:; worker-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html')
    response.end(bytes)
  } catch { response.writeHead(404); response.end() }
})
await new Promise(/* 等待本地测试服务器监听随机端口。 */ resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const report = []
/** 按完整名称查找安全验收中的按钮。 */
const btn = (page, name) => page.getByRole('button', { name, exact: true })
/** 等页面处理与自动保存都结束后再核对数据。 */
const saved = page => page.waitForFunction(/* 同时检查自动保存与文件处理提示是否消失。 */ () => !document.body.innerText.includes('正在自动保存') && !document.body.innerText.includes('正在处理…'))
/** 先订阅下载事件再触发按钮，避免漏接生成的文件。 */
async function download(page, name) {
  const [result] = await Promise.all([page.waitForEvent('download'), btn(page, name).click()])
  return fs.readFile(await result.path())
}
try {
  for (const config of [
    { name: 'edge-offline', executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', entry: new URL('../../jx-v41-offline.html', root).href },
    { name: 'chrome-static', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', entry: `http://127.0.0.1:${port}/` },
  ]) {
    const browser = await chromium.launch({ executablePath: config.executablePath, headless: true })
    const errors = [], outside = [], contexts = []
    /** 建立隔离的浏览器上下文，并登记资源供结束时回收。 */
    async function newPage() {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
      contexts.push(context)
      context.on('request', /* 记录离开当前回环服务地址的 HTTP 请求。 */ request => { if (/^https?:/.test(request.url()) && !request.url().startsWith(`http://127.0.0.1:${port}/`)) outside.push(request.url()) })
      const page = await context.newPage()
      page.setDefaultTimeout(20000)
      page.on('pageerror', /* 收集安全验收时的浏览器运行异常。 */ error => errors.push(error.message))
      page.on('dialog', /* 自动处理测试需要的确认弹窗。 */ dialog => dialog.accept())
      await page.goto(config.entry + '#/cleaning')
      return page
    }
    try {
      let page = await newPage()
      await page.getByLabel('选择导入文件', { exact: true }).setInputFiles({ name: 'risk.csv', mimeType: 'text/csv', buffer: Buffer.from('名称,日期\n=1+1,2026-99-99') })
      await btn(page, '行处理').click()
      await btn(page, '删除完全空白行').click()
      await page.getByText('没有完全空白行', {exact:false}).waitFor()
      assert.equal(await btn(page, '预览').count(), 0)
      await btn(page, '取消').click()
      await btn(page, '日期 列操作').click()
      await btn(page, '格式与类型').click()
      await btn(page, '统一日期格式').click()
      await btn(page, '预览').click()
      await btn(page, '定位 B2').click()
      await btn(page, '保留原值').click()
      await btn(page, '应用').click()
      await saved(page)
      await page.getByLabel('导出文件格式', { exact: true }).selectOption('csv')
      let downloads = 0
      page.on('download', /* 统计触发的下载事件，检查无效输入是否产生文件。 */ () => downloads++)
      await btn(page, '导出 CSV').click()
      await page.getByRole('alert').filter({ hasText: '公式型文本' }).waitFor()
      assert.equal(downloads, 0)
      await page.getByLabel('导出文件格式', { exact: true }).selectOption('xlsx')
      const xlsx = read(await download(page, '导出 XLSX'), { type: 'buffer' })
      const formula = xlsx.Sheets[xlsx.SheetNames[0]].A2
      assert.equal(formula.v, '=1+1'); assert.equal(formula.t, 's'); assert.equal(formula.f, undefined)
      await page.getByRole('link', { name: '首页', exact: true }).click()
      await btn(page, '备份项目').click()
      const plain = await download(page, '下载普通备份')
      const payload = JSON.parse(JSON.parse(plain.toString()).payload)
      assert.equal(payload.version, 4)
      const savedSteps = payload.versions.at(-1).operation.config.tableSteps
      assert.equal(savedSteps[0].decisions[0].original, '2026-99-99')
      await btn(page, '备份项目').click()
      await page.getByLabel('加密备份', { exact: false }).check()
      await page.getByLabel('设置密码', { exact: true }).fill('v41-test')
      await page.getByLabel('确认密码', { exact: true }).fill('v41-test')
      const encrypted = await download(page, '下载加密备份')
      for (const [index, buffer] of [plain, encrypted].entries()) {
        page = await newPage()
        await btn(page, '恢复项目').click()
        await page.getByLabel('选择项目备份文件').setInputFiles({ name: 'restore.jx', mimeType: 'application/json', buffer })
        if (index) {
          await page.getByLabel('备份密码', { exact: true }).fill('wrong')
          await btn(page, '解锁并继续').click()
          await page.getByText(/密码错误或加密项目包已损坏/).waitFor()
          await page.getByLabel('备份密码', { exact: true }).fill('v41-test')
          await btn(page, '解锁并继续').click()
        }
        await btn(page, '恢复此项目').click()
        await page.getByText('risk.csv', { exact: true }).waitFor()
        await saved(page)
        const stored = await page.evaluate(/* 只读取项目版本与清洗复核状态供断言。 */ () => new Promise(/* 将项目库的打开与查询事件转换成可等待的结果。 */ (resolve, reject) => {
          const request = indexedDB.open('jianxu-d1-project', 1)
          request.onerror = /* 打开库失败时向浏览器测试返回原错误。 */ () => reject(request.error)
          request.onsuccess = /* 选择最近保存项目，继续读取版本与复核记录。 */ () => {
            const db = request.result, get = db.transaction('projects').objectStore('projects').get('latest')
            get.onsuccess = /* 返回版本及复核摘要，并及时关闭数据库连接。 */ () => { resolve({ version: get.result.version, steps: get.result.versions.at(-1).operation.config.tableSteps }); db.close() }
          }
        }))
        assert.equal(stored.version, 4)
        assert.deepEqual(stored.steps, savedSteps)
      }
      for (const width of [1912, 1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 1000 })
        await page.screenshot({ path: fileURLToPath(new URL(`${config.name}-${width}.png`, evidence)), fullPage: true })
      }
      await page.setViewportSize({ width: 1440, height: 1000 })
      await page.getByLabel('选择导入文件', { exact: true }).setInputFiles({ name: 'cancel.csv', mimeType: 'text/csv', buffer: Buffer.from(Array(100000).fill(Array(40).fill('1').join(',')).join('\n')) })
      await btn(page, '取消文件处理').click()
      await page.getByRole('alert').filter({ hasText: '取消' }).waitFor()
      assert.equal(await page.getByText('risk.csv', { exact: true }).count(), 1)
      assert.deepEqual(errors, []); assert.deepEqual(outside, [])
      report.push({ name: config.name, browser: browser.version(), passed: ['CSV blocked', 'XLSX literal', 'review backup', 'fresh storage restore plain/encrypted', 'wrong password rejected', '5 widths', 'cancel preserves project'], errors, outside })
    } catch (error) {
      for (const context of contexts) for (const page of context.pages()) await fs.writeFile(new URL(`${config.name}-failure.txt`, evidence), await page.locator('body').innerText()).catch(/* 写故障证据失败时保留原始验收错误。 */ () => {})
      throw error
    } finally { await browser.close() }
  }
  await fs.writeFile(new URL('browser-security.json', evidence), JSON.stringify(report, null, 2))
  process.stdout.write(JSON.stringify(report, null, 2))
} finally { await new Promise(/* 在结束验收前等待本地静态服务关闭。 */ resolve => server.close(resolve)) }
