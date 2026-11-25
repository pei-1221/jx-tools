import { chromium } from 'playwright'
import fs from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import assert from 'node:assert/strict'
import process from 'node:process'
import { createProject, bindVersion } from '../src/domain/project.ts'
import { executeCleaningPlan, saveCleaningPlan } from '../src/cleaning/project-actions.ts'
import { upgradeReviewState } from '../src/domain/review-state.ts'
import { packProject } from '../src/domain/project-package.ts'
import { read, utils } from 'xlsx'
let project = createProject(new TextEncoder().encode('名称\n a \na\nb'), 'history.csv', 'cleaning')
const versions = []
for (const operation of ['trim', 'deduplicate', 'upper']) {
  const id = project.modules.cleaning.inputId
  project = executeCleaningPlan(saveCleaningPlan(project, id, [{ id: operation, operation, columns: [0] }]), id, [{ id: operation, operation, columns: [0] }])
  versions.push(project.versions.at(-1).id)
  if (operation !== 'upper') project = bindVersion(project, 'cleaning', versions.at(-1))
}
const buffer = Buffer.from(await packProject(await upgradeReviewState(project, false)))
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = [], positions = []
let accept = true
page.on('dialog', /* 按当前场景确认或取消浏览器对话框。 */ dialog => accept ? dialog.accept() : dialog.dismiss())
page.on('pageerror', /* 记录历史版本操作中的页面错误。 */ error => errors.push(error.message))
/** 按完整名称定位历史版本操作按钮。 */
const btn = name => page.getByRole('button', { name, exact: true })
try {
  await page.goto(new URL('../../../jx-v41-offline.html', import.meta.url).href + '#/cleaning')
  await btn('恢复项目').click()
  await page.getByLabel('选择项目备份文件').setInputFiles({ name: 'history.jx', mimeType: 'application/json', buffer })
  await btn('恢复此项目').click()
  const picker = page.getByLabel('当前工作表的数据版本', { exact: true })
  await picker.selectOption(versions[1])
  const rollback = btn('回退并重做')
  await rollback.waitFor()
  for (const width of [1912, 1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 })
    const left = await picker.boundingBox(), right = await rollback.boundingBox()
    assert.ok(left && right && right.x >= left.x + left.width - 1)
    assert.ok(Math.min(left.y + left.height, right.y + right.height) > Math.max(left.y, right.y))
    positions.push({ width, picker: left, rollback: right })
  }
  accept = false
  await rollback.click()
  assert.equal(await picker.inputValue(), versions[1])
  accept = true
  await rollback.click()
  await page.getByText(/已回退，等待重新执行/).waitFor()
  await btn('预览变更').click()
  await btn('✓ 确认执行').click()
  const [download] = await Promise.all([page.waitForEvent('download'), btn('导出当前工作表为 XLSX').click()])
  const book = read(await fs.readFile(await download.path()), { type: 'buffer' })
  assert.deepEqual(utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 }), [['名称'], ['a'], ['b']])
  assert.deepEqual(errors, [])
  const result = { passed: ['history switch', 'rollback cancel', 'rollback confirm', 'replay and export'], positions, errors }
  await fs.writeFile(new URL('../../../evidence/browser-history.json', import.meta.url), JSON.stringify(result, null, 2))
  process.stdout.write(JSON.stringify(result, null, 2))
} finally { await browser.close() }
