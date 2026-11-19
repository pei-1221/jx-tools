/* global localStorage, IDBObjectStore, DOMException */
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
import { readAttendanceSource } from '../src/domain/attendance-workbench/source.ts'
import { saveSupplement } from '../src/domain/attendance-workbench/records.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { countDay } from '../src/domain/attendance-workbench/day-counts.ts'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
import { packProject } from '../src/domain/project-package.ts'

const month = '2026-11', date = '2026-11-30'
const rows = [['工号','001','姓名','合成甲','部门','测试'],[30],['08:12 11:00'],['工号','002','姓名','合成乙','部门','测试'],[30],['09:00 12:00 13:00 18:00']]
const evidence = new URL('../../../evidence/', import.meta.url)
await fs.mkdir(evidence, { recursive: true })
const browser = await chromium.launch({ headless: true, ...(process.env.JX_BROWSER ? { executablePath: process.env.JX_BROWSER } : {}) })
const entry = new URL('../../../jx-v41-offline.html', import.meta.url).href + '#/attendance'
const results = []
const errors = [], network = []
/** 按完整按钮名称定位当前页面的操作。 */
const button = (page, name) => page.getByRole('button', { name, exact: true })
/** 读取保存后的项目，以核对手工取卡写入的结果。 */
const stored = page => page.evaluate(/* 在浏览器内打开项目库并等待读取完成。 */ () => new Promise(/* 把数据库事件转换为可等待的项目快照。 */ (resolve, reject) => {
  const request = indexedDB.open('jianxu-d1-project', 1)
  request.onerror = /* 无法打开项目库时报告具体存储错误。 */ () => reject(request.error)
  request.onsuccess = /* 从项目表读取最近一次持久化版本。 */ () => {
    const db = request.result
    const read = db.transaction('projects').objectStore('projects').get('latest')
    read.onerror = /* 读取项目失败时关闭连接并上报错误。 */ () => { db.close(); reject(read.error) }
    read.onsuccess = /* 取得项目快照后关闭连接并返回。 */ () => { db.close(); resolve(read.result) }
  }
}))
/** 打开指定合成员工当天的取卡编辑器。 */
async function openEditor(page) {
  await page.getByRole('button', { name: /^合成甲 2026-11-30 / }).first().click()
  const drawer = page.locator('dialog.hours-drawer[open]')
  await drawer.getByRole('button', { name: /下班卡修改$/ }).first().click()
  const dialog = page.locator('dialog.attendance-punch-dialog[open]')
  await dialog.waitFor()
  return dialog
}
/** 选中十一点的真实打卡并填写核实依据。 */
async function choose(dialog, reason) {
  await dialog.getByRole('radio', { name: /11:00/ }).check()
  await dialog.getByLabel('核实依据', { exact: true }).fill(reason)
}
try {
  for (const four of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    await context.addInitScript(/* 预设指引已读，使验收直接进入取卡流程。 */ () => localStorage.setItem('jx:guide:v1:attendance', 'seen'))
    const page = await context.newPage()
    page.on('pageerror', /* 记录手工取卡过程中的页面异常。 */ e => errors.push(e.message))
    page.on('request', /* 收集打卡编辑期间的网络请求。 */ r => { if (/^https?:/.test(r.url())) network.push(r.url()) })
    await page.goto(entry)
    let project = await upgradeReviewState(createProject(exportWorksheet(rows, '打卡'), '合成选卡.xlsx', 'attendance'), false)
    const state = project.modules.attendance
    const source = readAttendanceSource(versionById(project, state.inputId), month, state.config.mapping)
    let w = defaultWorkspace(four)
    w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
    if (four) w.rules.points[2].scheduled = '13:00'
    w = saveSupplement(w, { id:'rest',employee:'001',date,type:'休息日确认',start:'11:00',end:'18:00',reason:'单位批准休息',confirmSchedule:true }, source.employees, month)
    project = persistAttendance(project, { ...state, config:{...state.config,month},workbench:w,calculated:true })
    await button(page, '恢复项目').click()
    await page.getByLabel('选择项目备份文件').setInputFiles({name:'合成.jx',mimeType:'application/json',buffer:Buffer.from(await packProject(project))})
    await button(page, '恢复此项目').click()
    await page.waitForFunction(/* 等待文件处理结束且文件输入恢复可用。 */ ()=>!document.querySelector('input[type=file]')?.disabled)
    const before = await stored(page)
    let dialog = await openEditor(page)
    await choose(dialog, '')
    await button(dialog, '保存并重新计算').click()
    assert.equal(await dialog.isVisible(), true)
    assert.deepEqual(await stored(page), before, 'empty reason must not save')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('dialog.attendance-punch-dialog[open]').count(), 0)
    assert.equal(await page.locator('dialog.hours-drawer[open]').count(), 1, 'Escape closes only child dialog')
    await page.locator('dialog.hours-drawer[open]').getByRole('button', { name: /下班卡修改$/ }).first().click()
    dialog = page.locator('dialog.attendance-punch-dialog[open]')
    await choose(dialog, '核实当天11点下班')
    assert.match(await dialog.locator('.punch-comparison').innerText(), /2h/)
    await page.screenshot({ path: fileURLToPath(new URL(`punch-${four?'four':'two'}-desktop.png`, evidence)) })
    for (const width of [540,390]) {
      await page.setViewportSize({width,height:940})
      const rect = await dialog.boundingBox()
      assert(rect && rect.x>=0 && rect.x+rect.width<=width+1 && rect.y>=0 && rect.y+rect.height<=941)
      assert(await dialog.evaluate(/* 核对窄屏编辑弹层没有横向溢出。 */ el=>el.scrollWidth<=el.clientWidth+1), 'dialog must not overflow horizontally')
    }
    await page.setViewportSize({width:1440,height:1000})
    await button(dialog, '保存并重新计算').click()
    await dialog.waitFor({state:'hidden'})
    const saved = await stored(page)
    assert.equal(saved.modules.attendance.workbench.punchOverrides.length,1)
    assert.equal(saved.modules.attendance.workbench.punchAudit.length,1)
    assert.deepEqual(saved.bytes,before.bytes)
    assert.deepEqual(saved.modules.attendance.workbench.rules,before.modules.attendance.workbench.rules)
    const all = calculateWorkbench(source,month,saved.modules.attendance.workbench)
    const target=all.find(/* 选出刚编辑员工和日期对应的计算行。 */ d=>d.employee==='001'&&d.date===date)
    assert.equal(target.recognizedSeconds,7200)
    assert.equal(target.pending,false)
    assert.equal(countDay(target,saved.modules.attendance.workbench)[1],.5)
    assert.equal(countDay(target,saved.modules.attendance.workbench)[11],.5)
    assert.deepEqual(all.filter(/* 提取非目标员工日期，用于保存前后逐项对照。 */ d=>d.employee!=='001'||d.date!==date),calculateWorkbench(source,month,w).filter(/* 重算后保留非目标行，检查手工编辑影响范围。 */ d=>d.employee!=='001'||d.date!==date))
    await page.reload()
    await button(page,'继续最近项目 →').click()
    dialog=await openEditor(page)
    await button(dialog,'恢复自动取卡').click()
    await dialog.getByLabel('核实依据',{exact:true}).fill('恢复规则取卡')
    await button(dialog,'保存并重新计算').click()
    await dialog.waitFor({state:'hidden'})
    const automatic=await stored(page)
    assert.equal(automatic.modules.attendance.workbench.punchOverrides.length,0)
    assert.equal(automatic.modules.attendance.workbench.punchAudit.length,2)
    assert.deepEqual(calculateWorkbench(source,month,automatic.modules.attendance.workbench),calculateWorkbench(source,month,w))
    // A quota/transaction error must retain the last durable project and the user's draft.
    await page.locator('dialog.hours-drawer[open]').getByRole('button',{name:/下班卡修改$/}).first().click()
    dialog=page.locator('dialog.attendance-punch-dialog[open]')
    await choose(dialog,'保存失败后保留草稿')
    await page.evaluate(/* 临时替换本地项目写入方法，模拟一次配额耗尽。 */ ()=>{
      const original=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=/* 只让项目表下一次写入失败，并立即还原原方法。 */ function(...args){
        if(this.name==='projects'){IDBObjectStore.prototype.put=original;throw new DOMException('synthetic quota','QuotaExceededError')}
        return original.apply(this,args)
      }
    })
    await button(dialog,'保存并重新计算').click()
    await dialog.getByRole('alert').filter({hasText:'项目保存失败'}).waitFor()
    assert.equal(await dialog.locator('textarea').inputValue(),'保存失败后保留草稿')
    assert.deepEqual(await stored(page),automatic)
    results.push({mode:four?'four':'two',checks:['empty reason blocked','nested Escape','preview','desktop and narrow layout','atomic save','employee/date isolation','reload','restore automatic','quota failure preserves data and draft']})
    await context.close()
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(network,[])
  await fs.writeFile(new URL('daily-punch-browser.json',evidence),JSON.stringify({results,errors,network},null,2))
  process.stdout.write(JSON.stringify({results,errors,network},null,2)+'\n')
} catch (cause) {
  const page = browser.contexts()[0]?.pages()[0]
  if (page) {
    await page.screenshot({path:fileURLToPath(new URL('daily-punch-failure.png',evidence))})
    await fs.writeFile(new URL('daily-punch-failure.txt',evidence),await page.locator('body').innerText())
  }
  throw cause
} finally { await browser.close() }
