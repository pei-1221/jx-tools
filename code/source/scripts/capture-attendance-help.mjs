/* global localStorage */
// Captures real browser states only. Does not fabricate missing or unsupported scenarios.
// Start npm run dev, then JX_HELP_URL=http://127.0.0.1:5173 JX_BROWSER=<Chrome path> node scripts/capture-attendance-help.mjs
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
const out = new URL('../src/attendance/help-shots/', import.meta.url)
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ headless: true, ...(process.env.JX_BROWSER ? { executablePath: process.env.JX_BROWSER } : {}) })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
await context.addInitScript(() => localStorage.setItem('jx:guide:v1:attendance', 'seen'))
const page = await context.newPage()
const captured = [], errors = []
page.on('pageerror', e => errors.push(e.message))
async function shot(id, selector) {
  const target = page.locator(selector).filter({ visible: true }).first()
  if (!await target.count()) throw new Error(`Missing real target: ${id} ${selector}`)
  await target.scrollIntoViewIfNeeded()
  const rect = await target.boundingBox()
  if (!rect) throw new Error(`Missing bounds: ${id}`)
  // Annotation is an overlay; the actual application content remains untouched.
  await page.evaluate(({rect}) => {
    const box = document.createElement('div'); box.id = 'sop-capture-box'
    Object.assign(box.style, {position:'fixed',pointerEvents:'none',left:`${rect.x}px`,top:`${rect.y}px`,width:`${rect.width}px`,height:`${rect.height}px`,border:'3px solid #e34747',boxSizing:'border-box',zIndex:'2147483647'})
    document.body.append(box)
  }, { rect })
  await page.screenshot({ path: new URL(id + '.png', out).pathname })
  await page.evaluate(() => document.getElementById('sop-capture-box')?.remove())
  captured.push({id, selector, viewport:{width:1440,height:1000}, capturedAt:new Date().toISOString()})
}
try {
  await page.goto((process.env.JX_HELP_URL ?? 'http://127.0.0.1:5173') + '/#/attendance')
  await page.getByRole('button', {name:'选择文件',exact:true}).waitFor()
  await shot('entry','.project-import-zone')
  await shot('restore','.project-actions')
  const rows = [['工号','001','姓名','示例甲','部门','演示部门'],[7],['09:00 12:00 13:00 18:00']]
  await page.getByLabel('选择导入文件').setInputFiles({name:'帮助演示.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(exportWorksheet(rows,'打卡'))})
  await page.locator('input[type=month]').fill('2026-11')
  await shot('sheet','.project-source-version');await shot('month','.month-picker')
  await shot('import-preview','.import-preview-heading');await shot('import-next','.attendance-stage-0 > .card > .button-row')
  await page.getByRole('button',{name:'下一步：确认规则',exact:true}).click()
  for (const [id,selector] of [['rules-mode','.rule-mode'],['rules-shifts','.rule-shifts'],['rules-week','.rule-workweek'],['rules-summary','.rule-summary-column']]) await shot(id,selector)
  await page.getByRole('button',{name:'确认规则，开始核对 →',exact:true}).click()
  await shot('review-tabs','.attendance-table-card .attendance-tabs');await shot('review-filter','.review-table-toolbar');await shot('legend','.review-legend-line')
  for (const [name,id] of [['天数统计','days'],['工时表','hours']]) {
    await page.getByRole('tab',{name,exact:true}).click();await shot(id,id==='days'?'.days-summary-scroll':'.hours-summary-scroll')
    if(id==='hours')await shot('hours-options','.hours-view-options')
    await page.getByRole('button',{name:'计算说明',exact:true}).click();await shot(id+'-help','dialog[open]');await page.getByRole('button',{name:'知道了',exact:true}).click()
  }
  await page.getByRole('button',{name:'查看员工逐日明细',exact:false}).click()
  await shot('detail-date','.hours-daily-table');await shot('detail-result','.review-day-actions')
  await page.getByRole('button',{name:'补充记录',exact:true}).click()
  await shot('records-type','.records-panel select');await shot('records-time','.records-panel .configuration-row')
  await page.getByLabel('关闭员工工时详情').click()
  await page.getByRole('button',{name:'批量处理',exact:false}).click();await shot('bulk-toolbar','.bulk-toolbar')
  await page.getByRole('button',{name:'预览报表',exact:true}).click()
  await shot('export-tabs','.export-preview .attendance-tabs');await shot('export-summary','.export-check-summary');await shot('export-download','.export-settings')
  if(errors.length)throw new Error(errors.join('\n'))
} finally {
  await writeFile(new URL('manifest.json',out),JSON.stringify({sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),captured,errors},null,2))
  await browser.close()
}
