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
const button = (page, name) => page.getByRole('button', { name, exact: true })
const stored = page => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('jianxu-d1-project', 1)
  request.onerror = () => reject(request.error)
  request.onsuccess = () => {
    const db = request.result
    const read = db.transaction('projects').objectStore('projects').get('latest')
    read.onerror = () => { db.close(); reject(read.error) }
    read.onsuccess = () => { db.close(); resolve(read.result) }
  }
}))
async function openEditor(page) {
  await page.getByRole('button', { name: /^合成甲 2026-11-30 / }).first().click()
  const drawer = page.locator('dialog.hours-drawer[open]')
  await drawer.getByRole('button', { name: /下班卡修改$/ }).first().click()
  const dialog = page.locator('dialog.attendance-punch-dialog[open]')
  await dialog.waitFor()
  return dialog
}
async function choose(dialog, reason) {
  await dialog.getByRole('radio', { name: /11:00/ }).check()
  await dialog.getByLabel('核实依据', { exact: true }).fill(reason)
}
try {
  for (const four of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    await context.addInitScript(() => localStorage.setItem('jx:guide:v1:attendance', 'seen'))
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', r => { if (/^https?:/.test(r.url())) network.push(r.url()) })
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
    await page.waitForFunction(()=>!document.querySelector('input[type=file]')?.disabled)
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
      assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1), 'dialog must not overflow horizontally')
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
    const target=all.find(d=>d.employee==='001'&&d.date===date)
    assert.equal(target.recognizedSeconds,7200)
    assert.equal(target.pending,false)
    assert.equal(countDay(target,saved.modules.attendance.workbench)[1],.5)
    assert.equal(countDay(target,saved.modules.attendance.workbench)[11],.5)
    assert.deepEqual(all.filter(d=>d.employee!=='001'||d.date!==date),calculateWorkbench(source,month,w).filter(d=>d.employee!=='001'||d.date!==date))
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
    await page.evaluate(()=>{
      const original=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(...args){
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
