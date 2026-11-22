import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { chromium } from 'playwright'

const browser = await chromium.launch({ executablePath:process.env.JX_BROWSER_PATH || undefined })
try {
  const page = await browser.newPage({ viewport:{ width:1440,height:900 } })
  page.setDefaultTimeout(6000)
  const button = name => page.getByRole('button',{ name,exact:true })
  const field = name => page.getByLabel(name,{ exact:true })
  const cell = value => page.getByRole('cell',{name:value,exact:true}).first()
  page.on('dialog', dialog => dialog.accept())
  await page.goto((process.argv[2] ?? 'http://127.0.0.1:5173/') + '#/cleaning')
  await field('选择导入文件').setInputFiles({name:'订单.csv',mimeType:'text/csv',
    buffer:Buffer.from('序号,姓名,金额\n1,张三,100\n2,张三,20\n3,李四,10')})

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
  const boxes = await Promise.all([field('公式'),field('结果列名'),button('预览')].map(el=>el.boundingBox()))
  assert.ok(boxes.every(b=>Math.abs(b.y-boxes[0].y)<2))
  assert.ok(boxes[2].x-(boxes[1].x+boxes[1].width)<160)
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
  process.stdout.write('清洗参数、步骤编辑与移除、宽窄屏布局验收通过。\n')
} finally {
  await browser.close()
}
