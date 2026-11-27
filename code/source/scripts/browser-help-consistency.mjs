/* global localStorage, requestAnimationFrame */
// Build and build-offline first. --baseline checks the preserved original HTML.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import { fileURLToPath } from 'node:url'
import { createProject, versionById } from '../src/domain/project.ts'
import { upgradeReviewState } from '../src/domain/review-state.ts'
import { persistAttendance } from '../src/domain/attendance-project.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { monthDates, seconds } from '../src/domain/attendance-workbench/time.ts'
import { isRestDate } from '../src/domain/attendance-workbench/calendar.ts'
import { saveSupplement } from '../src/domain/attendance-workbench/records.ts'
import { confirmAttendancePunches } from '../src/domain/attendance-workbench/attendance-confirmation.ts'
import { readAttendanceSource } from '../src/domain/attendance-workbench/source.ts'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
import { packProject } from '../src/domain/project-package.ts'

const baseline = process.argv.includes('--baseline')
const chrome = process.argv.includes('--chrome')
const run = (baseline ? 'baseline' : 'fixed') + (chrome ? '-chrome' : '-edge')
const root = new URL('../../../', import.meta.url)
const evidence = new URL(`evidence-help/${run}/`, root)
await fs.mkdir(evidence, { recursive: true })
const browser = await chromium.launch({ headless: true, executablePath: chrome ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' })
const result = { browser: browser.version(), run, checks: [], errors: [], requests: [] }
/** 按完整名称定位一致性验收使用的按钮。 */
const button = (page, name) => page.getByRole('button', { name, exact: true })
/** 保存实际值、预期值和比较结果，便于按步骤定位差异。 */
const check = (name, actual, expected) => result.checks.push({ name, actual, expected, pass: actual === expected })
/** 读取帮助操作前后的持久化项目快照。 */
const stored = page => page.evaluate(/* 在页面上下文中从项目数据库取得最新保存。 */ () => new Promise(/* 把数据库读取的成功或失败交给等待方。 */ (resolve, reject) => {
  const request = indexedDB.open('jianxu-d1-project', 1)
  request.onerror = /* 项目数据库打开失败时保留底层错误。 */ () => reject(request.error)
  request.onsuccess = /* 使用只读事务读取最近保存的项目。 */ () => {
    const db = request.result, read = db.transaction('projects').objectStore('projects').get('latest')
    read.onerror = /* 读取失败时关闭连接并报告错误。 */ () => { db.close(); reject(read.error) }
    read.onsuccess = /* 读取完成后释放连接并返回项目。 */ () => { db.close(); resolve(read.result) }
  }
}))
/** 生成指定打卡模式和工时情景的合成数据，供帮助与结果对照。 */
async function fixture(four, scenario) {
  const month = '2026-11', date = '2026-11-29'
  let w = defaultWorkspace(four)
  w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
  if (four) w.rules.points[2].scheduled = '13:00'
  const dates = monthDates(month)
  const stamps = four ? '09:00 12:00 13:00 18:00' : '09:00 18:00'
  const rows = [['工号','001','姓名','合成甲','部门','测试'], dates.map(/* 取出每个日期的日号，用于构造区块表日期行。 */ d => Number(d.slice(-2))), dates.map(/* 为休息、常规出勤和月底差额场景生成对应打卡。 */ d => scenario === 'offset' && d === '2026-11-30' ? stamps.replace('18:00', '17:00') : !isRestDate(d, w.rules) || d === date ? stamps : '')]
  let project = await upgradeReviewState(createProject(exportWorksheet(rows, '打卡'), '合成回归.xlsx', 'attendance'), false)
  const state = project.modules.attendance
  const source = readAttendanceSource(versionById(project, state.inputId), month, state.config.mapping)
  if (scenario === 'rest' || scenario === 'offset') w = saveSupplement(w, { id: 'rest', employee: '001', date: scenario === 'offset' ? date : '2026-11-30', type: '休息日确认', start: scenario === 'offset' ? '10:00' : '09:00', end: '18:00', reason: '合成批准休息', confirmSchedule: true }, source.employees, month)
  if (scenario === 'work' || scenario === 'offset') {
    const nodes = four ? scenario === 'offset' ? [0, 1] : [0, 1, 2, 3] : [0, 3]
    const choices = Object.fromEntries(nodes.map(/* 为每个确认节点匹配该日真实打卡标识。 */ node => [node, source.punches.find(/* 要求打卡同时匹配目标日期和节点计划时刻。 */ p => p.date === date && p.seconds === seconds(w.rules.points[node].scheduled)).id]))
    w = confirmAttendancePunches(source, month, w, '001', date, choices, '合成确认出勤')
  }
  project = persistAttendance(project, { ...state, config: { ...state.config, month }, workbench: w, calculated: true })
  return project
}
try {
  for (const four of [false, true]) for (const scenario of ['base', 'rest', 'work', 'offset']) {
    const tag = `${four ? 'four' : 'two'}-${scenario}`
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    await context.addInitScript(/* 预置旧指引已读，隔离帮助一致性检查。 */ () => localStorage.setItem('jx:guide:v1:attendance', 'seen'))
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror', /* 将浏览器异常纳入一致性验收结果。 */ e => result.errors.push(e.message))
    page.on('request', /* 收集 HTTP 请求，核对本地帮助的请求来源。 */ r => { if (/^https?:/.test(r.url())) result.requests.push(r.url()) })
    await page.goto(new URL(baseline ? 'baseline-981f418.html' : 'jx-v41-offline.html', root).href + '#/attendance')
    const project = await fixture(four, scenario)
    await button(page, '恢复项目').click()
    await page.getByLabel('选择项目备份文件').setInputFiles({ name: '合成.jx', mimeType: 'application/json', buffer: Buffer.from(await packProject(project)) })
    await button(page, '恢复此项目').click()
    await page.getByRole('tab', { name: '工时表', exact: true }).click()
    const row = page.locator('.hours-summary-scroll tbody tr').first()
    check(tag + ': report expected', await row.locator('td').nth(3).innerText(), '168')
    const explanation = await row.locator('td').nth(4).innerText()
    if (scenario === 'work') check(tag + ': excess explanation', /多8h.*休息日出勤认可8h/.test(explanation), true)
    if (scenario === 'rest') { check(tag + ': approved rest explanation', /排休8h/.test(explanation), true); check(tag + ': no false deficit', /少8h/.test(explanation), false) }
    if (scenario === 'offset') { check(tag + ': offset sources retained', /休息日出勤认可1h/.test(explanation) && /早退1h/.test(explanation), true); check(tag + ': net zero', /^(多|少)\d/.test(explanation), false) }
    await button(row, '查看明细').click()
    const drawer = page.locator('dialog.hours-drawer[open]')
    await drawer.waitFor()
    const caption = await drawer.locator('.hours-drawer-header p').innerText()
    check(tag + ': drawer expected', caption.match(/应出勤 ([\d.]+)h/)?.[1], '168')
    if (scenario === 'work' && !four) await page.screenshot({ path: fileURLToPath(new URL('expected-hours.png', evidence)) })
    if (scenario === 'base' && !four) {
      await button(drawer, '补充记录').click()
      const before = JSON.stringify(await stored(page))
      for (const mode of ['escape', 'close', 'ack']) {
        if (!(await drawer.count())) await button(row, '查看明细').click()
        const draft = drawer.getByLabel('核实依据／原因', { exact: true })
        if (!(await draft.isVisible())) await button(drawer, '补充记录').click()
        await draft.fill('未保存草稿 ' + mode)
        const trigger = drawer.locator('.record-type-help-trigger')
        await trigger.click()
        const help = page.locator('dialog.record-type-help-dialog[open]')
        await help.waitFor()
        if (mode === 'escape') await page.keyboard.press('Escape')
        else await button(help, mode === 'close' ? '关闭类型使用说明' : '知道了').click()
        await help.waitFor({ state: 'hidden' })
        await page.evaluate(/* 连续等待两个浏览器渲染帧再读取布局。 */ () => new Promise(/* 安排下一帧回调，等待布局稳定。 */ resolve => requestAnimationFrame(/* 继续等待第二个渲染帧后结束。 */ () => requestAnimationFrame(resolve))))
        check(mode + ': parent remains open', await drawer.count(), 1)
        check(mode + ': draft visible', await draft.isVisible(), true)
        check(mode + ': draft retained', await page.getByLabel('核实依据／原因', { exact: true }).inputValue(), '未保存草稿 ' + mode)
        check(mode + ': trigger focused', await page.locator('.record-type-help-trigger').evaluate(/* 检查关闭说明后键盘焦点回到记录按钮。 */ el => document.activeElement === el), true)
        check(mode + ': persisted project unchanged', JSON.stringify(await stored(page)), before)
      }
      if (!(await drawer.count())) await button(row, '查看明细').click()
      await page.keyboard.press('Escape')
      await drawer.waitFor({ state: 'hidden' })
      check('parent Esc remains usable', await drawer.count(), 0)
    } else { await button(drawer, '关闭员工工时详情').click() }
    if (scenario === 'base' && !four) {
      for (const width of [1440, 540, 390, 320]) {
        await page.setViewportSize({ width, height: 900 })
        await button(page, '计算说明').click()
        const help = page.locator('dialog.attendance-hours-help[open]')
        check(`help ${width}: fixed basis explained`, /原工作日补记排休、个人休假或休息日确认出勤，保留原计划工时/.test(await help.innerText()), true)
        check(`help ${width}: no overflow`, await help.evaluate(/* 分别核对说明弹层及其正文容器的横向溢出。 */ el => el.scrollWidth <= el.clientWidth + 1 && el.querySelector('.attendance-days-help-body').scrollWidth <= el.querySelector('.attendance-days-help-body').clientWidth + 1), true)
        await button(help, '知道了').click()
      }
    }
    await context.close()
  }
  check('no browser errors', result.errors.length, 0)
  check('no network requests', result.requests.length, 0)
  const failures = result.checks.filter(/* 仅保留实际值与预期值不同的验收项。 */ c => !c.pass)
  assert.equal(failures.length, 0, failures.map(/* 将失败场景及实际结果组成定位信息。 */ c => c.name + ': got ' + c.actual).join('\n'))
} catch (error) { result.failure = error.message; throw error }
finally {
  await fs.writeFile(new URL('results.json', evidence), JSON.stringify(result, null, 2))
  process.stdout.write(JSON.stringify({ run, browser: result.browser, checks: result.checks.length, failed: result.checks.filter(/* 筛出失败步骤用于写入验收摘要。 */ c => !c.pass).map(/* 摘要只记录失败步骤名称及实际值。 */ c => ({ name: c.name, actual: c.actual })), error: result.failure }, null, 2) + '\n')
  await browser.close()
}
