/* global localStorage, window, Event */
// Captures real browser states only. Does not fabricate missing or unsupported scenarios.
// Start npm run dev, then JX_HELP_URL=http://127.0.0.1:5173 JX_BROWSER=<Chrome path> node scripts/capture-attendance-help.mjs
import { chromium } from 'playwright'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import { fileURLToPath } from 'node:url'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
const out = new URL('../src/attendance/help-shots/', import.meta.url)
const evidence = new URL('../../../evidence-attendance-help/', import.meta.url)
await mkdir(out, { recursive: true })
await mkdir(evidence, { recursive: true })
const browser = await chromium.launch({ headless: process.env.JX_HEADED !== '1', ...(process.env.JX_BROWSER ? { executablePath: process.env.JX_BROWSER } : {}) })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
await context.addInitScript(/* 预置指引已读，使截图对准真实操作页面。 */ () => localStorage.setItem('jx:guide:v1:attendance', 'seen'))
const page = await context.newPage()
page.on('dialog', /* 仅接受确认型弹窗，其他弹窗在截图流程中关闭。 */ dialog => dialog.type() === 'confirm' ? dialog.accept() : dialog.dismiss())
const captured = [], errors = []
const checks = []
/** 比较帮助开关前后的表单状态，检查未保存输入保留。 */
async function helpPreservesDraft() {
  /** 读取抽屉和其他表单控件中待保存的内容。 */
  const state = () => page.evaluate(/* 在浏览器上下文抓取当前表单状态。 */ () => ({
    inputs: [...document.querySelectorAll('.hours-drawer input, .hours-drawer select, .hours-drawer textarea')].map(/* 按无障碍名称与值配对保存输入，便于前后复查。 */ el=>[el.getAttribute('aria-label'),el.value]),
    header: document.querySelector('.hours-drawer-header')?.textContent,
    day: document.querySelector('.hours-drawer .review-person')?.textContent,
    report: document.querySelector('.attendance-table-card')?.textContent,
    filters: [...document.querySelectorAll('.review-table-toolbar input, .review-table-toolbar select')].map(/* 提取相关表单控件的当前值。 */ el => el.value),
    activeFilter: document.querySelector('.review-filter-buttons [aria-pressed="true"]')?.textContent,
  }))
  const before=await state()
  // The existing public help event is used to test nested-modal state; no business state is injected.
  await page.evaluate(/* 触发帮助入口事件，覆盖保留草稿的实际路径。 */ ()=>window.dispatchEvent(new Event('jx-attendance-help')))
  await page.getByLabel('关闭使用帮助',{exact:true}).click()
  assert.deepEqual(await state(),before)
  assert.ok(await page.locator('.hours-drawer[open]').isVisible())
  checks.push('公共帮助事件打开/叉号关闭后，员工、日期、报表、非默认搜索/部门/状态筛选与未保存登记输入保持一致')
}
/** 输入指定补录类型和时段以建立截图所需情景。 */
async function rangeRecord(type, start, end, id) {
  await page.getByLabel('类型', { exact: true }).selectOption(type)
  await page.getByLabel('开始时间', { exact: true }).fill(start)
  await page.getByLabel('结束时间', { exact: true }).fill(end)
  await page.getByLabel('核实依据／原因', { exact: true }).fill('虚构演示：已核实实际时段')
  await page.getByRole('button', { name: '预览调整', exact: true }).click()
  await page.locator('.record-adjustment-preview').waitFor()
  await shot(id, '.records-panel form')
  // Preview only: do not accidentally save the mutually exclusive example records.
  await page.locator('.records-panel').getByRole('button', { name: '清空', exact: true }).click()
}
page.on('pageerror', /* 记录示例截图流程中的浏览器运行异常。 */ e => errors.push(e.message))
/** 等待真实目标控件可见，标记其位置并输出对应场景截图。 */
async function shot(id, selector) {
  const target = page.locator(selector).filter({ visible: true }).first()
  await target.waitFor({ state: 'visible', timeout: 15000 })
  await target.evaluate(/* 将截图目标滚动到视口中央。 */ element => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const rect = await target.boundingBox()
  if (!rect) throw new Error(`Missing bounds: ${id}`)
  // Annotation is an overlay; the actual application content remains untouched.
  await page.evaluate(/* 在被指示的真实控件周围临时绘制截图定位框。 */ ({rect}) => {
    const box = document.createElement('div'); box.id = 'sop-capture-box'
    Object.assign(box.style, {position:'fixed',pointerEvents:'none',left:`${rect.x-4}px`,top:`${rect.y-4}px`,width:`${rect.width+8}px`,height:`${rect.height+8}px`,border:'2px solid #e34747',boxSizing:'border-box',zIndex:'2147483647'})
    const dialogs=[...document.querySelectorAll('dialog[open]')]
    ;(dialogs.at(-1) ?? document.body).append(box)
  }, { rect })
  await page.screenshot({ path: fileURLToPath(new URL(id + '.png', out)) })
  await page.evaluate(/* 截图后移除定位框，避免影响下一张图。 */ () => document.getElementById('sop-capture-box')?.remove())
  const bytes = await readFile(new URL(id + '.png', out))
  const previous = captured.findIndex(/* 按场景标识查找已有截图记录。 */ item => item.id === id)
  if (previous >= 0) captured.splice(previous, 1)
  captured.push({id, selector, viewport:{width:1440,height:1000}, capturedAt:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex')})
}
try {
  await page.goto((process.env.JX_HELP_URL ?? 'http://127.0.0.1:5173') + '/#/attendance')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', {name:'选择文件',exact:true}).waitFor()
  await shot('entry','.project-import-zone button')
  await shot('restore','.project-actions')
  await page.getByLabel('选择导入文件').setInputFiles({name:'虚构逐条.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(exportWorksheet([['工号','日期','打卡时间'],['001','2026-11-07','09:00']],'逐条'))})
  await shot('mapping','.attendance-stage-0 .configuration-row')
  const dates=Array.from({length:30},/* 生成从一开始的日号作为区块表列头。 */ (_,index)=>index+1)
  const rows = [['工号','001','姓名','示例甲','部门','演示部门'],dates,dates.map(/* 为不同日期填入正常、缺卡和重复打卡样例。 */ day=>day===1?'09:00 09:02 12:00 13:00 18:00 23:00':day===2?'09:00':day===3?'09:00 11:00':'09:00 12:00 13:00 18:00')]
  await page.getByLabel('选择导入文件').setInputFiles({name:'帮助演示.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(exportWorksheet(rows,'打卡'))})
  await page.getByText('帮助演示.xlsx',{exact:true}).first().waitFor()
  await page.getByText(/员工区块月表（试岗格式）/).waitFor()
  await page.locator('input[type=month]').fill('2026-11')
  await shot('sheet','.project-source-version');await shot('month','.month-picker')
  await shot('import-preview','.import-preview-heading');await shot('import-next','.attendance-stage-0 > .card > .button-row')
  await page.getByRole('button',{name:'下一步：确认规则',exact:true}).click()
  for (const [id,selector] of [['rules-mode','.rule-mode'],['rules-shifts','.rule-shifts'],['rules-week','.rule-workweek'],['rules-summary','.rule-summary-column']]) await shot(id,selector)
  await page.getByRole('button',{name:'两次打卡',exact:true}).click()
  await shot('rules-lunch','.rule-lunch')
  await page.getByRole('button',{name:'四次打卡',exact:true}).click()
  await page.locator('.rule-calendar-details > summary').click()
  await shot('rules-calendar','.rule-calendar-grid')
  await page.locator('.rule-advanced > summary').nth(0).click()
  await shot('rules-window','.rule-window-grid')
  await page.locator('.rule-advanced > summary').nth(1).click()
  await shot('rules-tolerance','.rule-advanced:nth-of-type(2)')
  await page.getByRole('button',{name:'确认规则，开始核对 →',exact:true}).click()
  await shot('review-tabs','.attendance-table-card .attendance-tabs');await shot('review-filter','.review-table-toolbar');await shot('legend','.review-legend-line')
  for (const [name,id] of [['天数统计','days'],['工时表','hours']]) {
    await page.getByRole('tab',{name,exact:true}).click();await shot(id,id==='days'?'.days-summary-scroll':'.hours-summary-scroll')
    if(id==='hours')await shot('hours-options','.hours-view-options')
    await page.getByRole('button',{name:'计算说明',exact:true}).click();await shot(id+'-help','dialog[open]');await page.getByRole('button',{name:'知道了',exact:true}).click()
  }
  await page.getByPlaceholder('搜索员工、工号、姓名').fill('示例甲')
  await page.getByRole('combobox', { name: '部门', exact: true }).selectOption('演示部门')
  await page.getByRole('group', { name: '核对筛选' }).getByRole('button', { name: '待核对', exact: true }).click()
  await page.getByRole('button',{name:'查看员工逐日明细',exact:false}).click()
  await shot('detail-date','.hours-daily-table');await shot('detail-result','.review-day-actions')
  await shot('detail-nodes','.session-cards')
  await page.getByRole('button', { name: '2026-11-03', exact: true }).click()
  await page.locator('.punch-edit-button').filter({visible:true}).nth(1).click()
  await page.locator('.attendance-punch-dialog').getByRole('radio').nth(1).check()
  await page.getByLabel('核实依据', { exact: true }).fill('虚构演示：核实上午实际11点下班')
  await shot('select-punch','.attendance-punch-dialog')
  await page.getByLabel('关闭当天取卡').click()
  await page.getByRole('button', { name: '2026-11-01', exact: true }).click()
  if(await page.locator('.review-unused').filter({visible:true}).count()) {
    await page.locator('.review-unused > summary').filter({visible:true}).first().click()
    await shot('unused','.review-unused[open]')
  }
  await page.getByRole('button',{name:'补充记录',exact:true}).click()
  await shot('records-type','.records-panel select')
  await rangeRecord('确认出勤', '09:00:00', '18:00:00', 'attendance-confirmation')
  await rangeRecord('休息日确认', '13:00:00', '18:00:00', 'records-time')
  await rangeRecord('事假', '13:00:00', '18:00:00', 'leave-record')
  await rangeRecord('因公外出', '09:00:00', '12:00:00', 'business-record')
  await rangeRecord('旷工', '13:00:00', '18:00:00', 'absence-record')
  await rangeRecord('加班', '09:00:00', '12:00:00', 'overtime-record')
  await page.getByLabel('类型',{exact:true}).selectOption('补卡')
  await page.getByLabel('补卡时间',{exact:true}).fill('09:01:00')
  await page.getByLabel('核实依据／原因',{exact:true}).fill('虚构测试：经核实补卡')
  await shot('punch-time', '.records-panel .configuration-row')
  await helpPreservesDraft()
  await page.getByRole('button',{name:'预览调整',exact:true}).click()
  await shot('records-preview','.record-adjustment-preview')
  await shot('records-save','.records-panel .button-row')
  await page.getByRole('button',{name:'确认保存并更新考勤',exact:true}).click()
  await page.locator('.record-save-success').filter({visible:true}).first().waitFor()
  await page.getByLabel('关闭员工工时详情').click()
  await page.getByRole('button',{name:'批量处理',exact:false}).click();await shot('bulk-toolbar','.bulk-toolbar')
  const [template] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'导出异常与补充模板',exact:true}).click()])
  const workbook = XLSX.read(await readFile(await template.path()),{type:'buffer'})
  const templateRows = XLSX.utils.sheet_to_json(workbook.Sheets['补充模板'],{header:1})
  templateRows.splice(10,templateRows.length-10,
    ['001','示例甲','2026-11-02','','','补卡','18:01','18:01','虚构批量测试'],
    ['001','示例甲','2026-11-02','','','补卡','09:00','09:00','虚构重复测试'],
    ['不存在','示例乙','2026-11-02','','','补卡','09:00','09:00','虚构错误测试'])
  workbook.Sheets['补充模板']=XLSX.utils.aoa_to_sheet(templateRows)
  await page.getByLabel('选择批量补充模板').setInputFiles({name:'虚构批量.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:XLSX.write(workbook,{type:'buffer',bookType:'xlsx'})})
  await shot('bulk-preview','.bulk-review')
  await shot('bulk-save','.bulk-review .button-row')
  await page.getByRole('button',{name:'仅保存通过的 1 条',exact:true}).click()
  await page.locator('.bulk-panel .record-save-success').waitFor()
  await shot('export-open','.review-export-actions')
  await page.getByRole('button',{name:'预览报表',exact:true}).click()
  await shot('export-tabs','.export-preview .attendance-tabs');await shot('export-summary','.export-check-summary');await shot('export-download','.export-settings')
  const [reportDownload] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/下载 XLSX/}).first().click()])
  if (!await reportDownload.path()) throw Error('报表下载失败')
  await page.getByRole('button',{name:'返回核对与补充',exact:true}).click()
  await shot('file-strip','.review-file-strip')
  await page.getByRole('button',{name:'项目管理',exact:true}).click()
  await page.getByRole('button',{name:'备份项目',exact:true}).click()
  await shot('backup','.project-backup-dialog')
  const [backupDownload] = await Promise.all([page.waitForEvent('download'),page.locator('.project-backup-dialog footer button').filter({hasText:'下载'}).click()])
  const backupBytes = await readFile(await backupDownload.path())
  if(await page.getByLabel('关闭项目弹窗').isVisible()) await page.getByLabel('关闭项目弹窗').click()
  await page.getByRole('button',{name:'恢复项目',exact:true}).click()
  await page.getByLabel('选择项目备份文件').setInputFiles({name:'虚构项目.jx',mimeType:'application/json',buffer:backupBytes})
  await page.locator('.restore-project-summary').waitFor()
  await shot('restore','.project-restore-dialog')
  await page.getByRole('button',{name:'恢复此项目',exact:true}).click()
  await page.locator('.project-restore-dialog').waitFor({state:'hidden'})
  checks.push('普通备份真实下载、读取预览并确认恢复完成')
  if(errors.length)throw new Error(errors.join('\n'))
} catch(error) {
  errors.push(error.message)
  await page.screenshot({path:fileURLToPath(new URL('capture-failure.png',evidence))}).catch(/* 失败现场截图写入失败时保留最初的异常。 */ ()=>{})
  throw error
} finally {
  await writeFile(new URL('manifest.json',out),JSON.stringify({sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),browser:browser.version(),url:process.env.JX_HELP_URL,syntheticDataOnly:true,checks,captured,errors},null,2))
  await browser.close()
}
