import assert from 'node:assert/strict'
import process from 'node:process'
import { chromium } from 'playwright'
import XLSX from 'xlsx'

const browser = await chromium.launch({ executablePath:process.env.JX_BROWSER_PATH || undefined })
try {
  const page = await browser.newPage({ viewport:{ width:1440,height:900 } })
  page.setDefaultTimeout(6000)
  const button = /* 按准确按钮名定位浏览器操作目标。 */ name => page.getByRole('button',{ name,exact:true })
  const field = /* 按表单标签定位要核对的字段。 */ name => page.getByLabel(name,{ exact:true })
  const cell = /* 按显示值找到预览中的目标单元格。 */ value => page.getByRole('cell',{name:value,exact:true}).first()
  // 按实际控件中心核对预览反馈，避免把上方字段标签算入居中高度。
  async function checkAlignment() {
    const layout = await page.locator('.jq-editor-layout').boundingBox()
    const actions = await page.locator('.jq-editor-actions').boundingBox()
    assert.ok(Math.abs(actions.x + actions.width - layout.x - layout.width) < 2)
    const feedback = page.locator('.jq-feedback')
    if (!await feedback.count()) return
    const box = await feedback.boundingBox()
    assert.ok(Math.abs(box.x + box.width / 2 - layout.x - layout.width / 2) < 2)
    if (layout.width > 680) {
      assert.ok(Math.abs(box.y + box.height / 2 - actions.y - actions.height / 2) < 2)
    } else {
      assert.ok(box.y + box.height <= actions.y)
      assert.ok(layout.x >= 0 && layout.x + layout.width <= page.viewportSize().width)
    }
  }
  page.on('dialog', /* 在自动化验证中确认删除操作。 */ dialog => dialog.accept())
  await page.goto((process.argv[2] ?? 'http://127.0.0.1:5173/') + '#/cleaning')
  const headers = ['序号','姓名','金额','手机号','证件号','邮箱']
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([headers,
    [1,'张三',100,'+86 138-0000-0000','11010519491231002x','Sales@EXAMPLE.COM'],
    [2,'张三',20,'13800000001','123','bad@'],[3,'李四',10,'13800000002']]),'订单')
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([headers,[4,'王五',30,'13800000003']]),'追加表')
  await field('选择导入文件').setInputFiles({name:'订单.xlsx',
    mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:XLSX.write(book,{type:'buffer',bookType:'xlsx'})})

  // 上下追加在预览前后使用同一控件行，按钮与字段对齐，表格不被空行推开。
  await button('合并表').click()
  await field('另一张表').selectOption({label:'追加表 · 原始数据'})
  const tableTop = (await page.locator('.jq-workbench thead').boundingBox()).y
  for (const action of ['预览','应用']) {
    const control = await field('方式').boundingBox()
    const primary = await button(action).boundingBox()
    assert.ok(Math.abs(primary.y + primary.height / 2 - control.y - control.height / 2) < 2)
    await checkAlignment()
    if (action === '预览') await button(action).click()
  }
  await cell('王五').waitFor()
  assert.ok(Math.abs((await page.locator('.jq-workbench thead').boundingBox()).y - tableTop) < 2)
  await button('取消').click()

  await button('手机号 列操作').click()
  await button('文本整理').click()
  await button('联系方式与证件').click()
  await button('整理手机号').click()
  await checkAlignment()
  await button('预览').click()
  await button('定位首处').waitFor()
  await checkAlignment()
  const mode = await field('方式').boundingBox()
  const apply = await button('应用').boundingBox()
  assert.ok(Math.abs(mode.y + mode.height / 2 - apply.y - apply.height / 2) < 2)
  await page.setViewportSize({width:390,height:844})
  await checkAlignment()
  await page.setViewportSize({width:1440,height:900})
  await button('取消').click()

  // 先选姓名再选序号，核实界面顺序、预览及写入结果一致。
  await button('合并列').click()
  await button('要合并的列').click()
  await field('姓名').check()
  await field('序号').check()
  await page.keyboard.press('Escape')
  assert.match(await button('要合并的列').innerText(),/姓名 → 序号/)
  await field('分隔符').fill('-')
  await button('预览').click()
  await cell('张三-1').waitFor()
  await button('应用').click()
  await button('步骤（1）').waitFor()

  await button('计算列').click()
  await field('插入字段').selectOption('金额')
  await button('×').click()
  await field('公式').press('End')
  await field('公式').press('2')
  assert.equal(await field('公式').inputValue(),'[金额]*2')
  const boxes = await Promise.all([field('公式'),field('结果列名'),button('预览')].map(/* 读取公式区控件坐标以验证排版。 */ el=>el.boundingBox()))
  assert.ok(Math.abs(boxes[1].y-boxes[0].y)<2)
  assert.ok(Math.abs(boxes[2].y-boxes[0].y)<2)
  await checkAlignment()
  await button('预览').click()
  await cell('200').waitFor()
  await button('取消').click()

  await button('分组汇总').click()
  await button('分组依据').click()
  await field('姓名').check()
  await button('分组依据').click()
  await field('求和列').selectOption('金额')
  await button('预览').click()
  await cell('120').waitFor()
  await checkAlignment()
  await field('统计方式').selectOption('count')
  assert.equal(await field('求和列').count(),0)
  await button('预览').click()
  await cell('2').waitFor()
  await button('取消').click()

  // 浮层不能推移表头；旧步骤支持编辑、取消和单独确认移除。
  const topBefore = (await page.locator('.jq-workbench thead').boundingBox()).y
  await button('步骤（1）').click()
  assert.equal((await page.locator('.jq-workbench thead').boundingBox()).y,topBefore)
  await button('编辑').click()
  await field('分隔符').fill('/')
  await button('预览').click()
  await cell('张三/1').waitFor()
  await button('取消').click()
  await cell('张三-1').waitFor()
  await page.setViewportSize({width:390,height:844})
  await button('步骤（1）').click()
  const panel = await page.locator('.jq-step-list > .jq-pop-content').boundingBox()
  assert.ok(panel.x>=0 && panel.x+panel.width<=390)
  await button('第 1 步更多操作').click()
  await button('移除').click()
  await button('步骤（0）').click()
  await page.getByText('暂无步骤',{exact:true}).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await button('步骤（0）').getAttribute('aria-expanded'),'false')
  await page.setViewportSize({width:1440,height:900})

  // 仅检查沿用原项目的步骤格式；重新打开后编辑，预览整理再取消可回到原值。
  const contacts = [
    ['手机号','仅检查大陆手机号','大陆手机号','+86 138-0000-0000','13800000000'],
    ['证件号','仅检查居民身份证','居民身份证','11010519491231002x','11010519491231002X'],
    ['邮箱','仅检查邮箱格式','统一邮箱格式','Sales@EXAMPLE.COM','Sales@example.com'],
  ]
  for (const [column,check,format,original,formatted] of contacts) {
    await button(column+' 列操作').click()
    await button('检查必填').waitFor()
    await button('文本整理').click()
    await button('联系方式与证件').click()
    await button('整理'+column).click()
    assert.equal(await field('方式').locator('option:checked').innerText(),format)
    await field('方式').selectOption({label:check})
    await button('预览').click()
    await cell(original).waitFor()
    if (column!=='手机号') await page.locator('.jq-attention').getByText('1 处待核对').waitFor()
    await button('应用').click()
    await button('步骤（1）').waitFor()
    await page.reload()
    await button('步骤（1）').click()
    await button('编辑').click()
    assert.equal(await field('方式').locator('option:checked').innerText(),check)
    await button('预览').click()
    await cell(original).waitFor()
    await field('方式').selectOption({label:format})
    assert.equal(await button('应用').count(),0)
    await button('预览').click()
    await cell(formatted).waitFor()
    await button('取消').click()
    await cell(original).waitFor()
    await button('步骤（1）').click()
    await button('第 1 步更多操作').click()
    await button('移除').click()
    await button('步骤（0）').waitFor()
  }
  process.stdout.write('清洗参数、步骤编辑与移除、宽窄屏布局验收通过。\n')
} finally {
  await browser.close()
}
