import console from "node:console"
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { Buffer } from 'node:buffer'
import { chromium } from 'playwright'
import XLSX from 'xlsx'

// 运行已启用账号与会员预览的构建，沿用原有本机账号入口和合成数据。
const directory=await mkdtemp(path.join(tmpdir(),'jx-member-')), origin='http://127.0.0.1:5194'
const backend=spawn(process.execPath,['server/user-account/acceptance.ts','dist',directory,'../../docs/account'],{env:{...process.env,JX_TRIAL_PORT:'5194'}})
let mail='', browser, page
backend.stdout.on('data',b=>{mail+=b.toString()})
try {
  await once(backend.stdout,'data')
  browser=await chromium.launch({executablePath:process.env.JX_BROWSER_PATH || undefined})
  page=await browser.newPage({viewport:{width:1440,height:900}})
  const uiErrors=[]
  page.on('pageerror',e=>uiErrors.push(e.message))
  page.setDefaultTimeout(6500)
  page.on('dialog',dialog=>dialog.accept())
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const trial=page.getByRole('dialog')
  await page.goto(origin+'/#/services')
  await page.getByRole('heading',{name:'会员套餐'}).waitFor()
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({width, height:900})
    for (const [name, price, days, module] of [
      ['考勤月卡', '¥19.90', 30, '考勤'], ['数据清洗月卡', '¥19.90', 30, '数据清洗'],
      ['全模块月卡', '¥49.00', 30], ['全模块季卡', '¥99.00', 90],
    ]) {
      if (module) await button(module).click()
      const plan=page.locator('article').filter({has:button('购买'+name)})
      await plan.getByText(/不限次/).waitFor()
      await button('购买'+name).click()
      const order = page.getByRole('dialog', {name:'确认订单'})
      const consent = order.getByRole('checkbox'), confirm = button('确认购买',order)
      await order.getByRole('heading',{name,exact:true}).waitFor()
      assert.equal(await order.locator('.order-price').textContent(), price)
      await order.getByText(/不限次/).waitFor()
      await order.getByText('自开通起 '+days+' 天 · 手动续费').waitFor()
      assert.equal(await consent.isChecked(),false)
      assert.ok(await confirm.isDisabled())
      for (const notice of ['会员服务协议','退款须知']) {
        await button('《'+notice+'》',order).click()
        const details=page.getByRole('dialog',{name:notice})
        if (notice==='会员服务协议') {
          await details.getByText(/不限次/).waitFor()
          await details.getByText(/同一范围提前续费.*不同范围各自计时/).waitFor()
        }
        await button('返回购买',details).click()
        assert.equal(await consent.isChecked(),false)
      }
      await consent.check()
      await button('《退款须知》',order).click()
      await page.keyboard.press('Escape')
      assert.ok(await consent.isChecked())
      assert.ok(await order.evaluate(el=>el.scrollWidth<=el.clientWidth))
      await confirm.click()
      await order.getByText('购买流程演示完成，未产生订单或扣款。').waitFor()
      assert.ok(await confirm.isDisabled())
      await button('取消',order).click()
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth))
  }
  await page.setViewportSize({width:1440,height:900})
  await page.getByRole('button',{name:/去试用/}).click()
  await button('登录试用',trial).first().click()
  await trial.getByLabel('邮箱',{exact:true}).fill('member@example.test')
  await trial.getByRole('checkbox').check()
  await button('获取验证码',trial).click()
  await trial.getByRole('status').waitFor()
  await trial.getByLabel('验证码',{exact:true}).fill(mail.match(/member@example\.test\s+(\d{6})/)[1])
  await button('登录',trial).click()
  await trial.waitFor({state:'hidden'})
  await page.getByText(/我的权益/).waitFor()
  await page.getByRole('button',{name:/去试用/}).click()
  await trial.getByRole('link',{name:'进入工具'}).nth(1).click()
  await page.addLocatorHandler(button('跳过指引'),async()=>{await button('跳过指引').click()})
  const book=XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['姓名','金额'],[' 批次甲 ',100],['',null],['批次乙',200]]),'订单')
  await page.getByLabel('选择导入文件').setInputFiles({name:'测试.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(book,{type:'buffer',bookType:'xlsx'}))})
  await button('行处理').click();await button('删除完全空白行').click()
  if(await button('预览').isVisible())await button('预览').click()
  await button('应用').click()
  const panel=page.locator('.member-reuse')
  await panel.getByLabel('模板名称').fill('每周清洗')
  await button('保存当前设置',panel).click()
  await panel.getByText(/模板已保存/).waitFor()
  for(let i=0;i<2;i++){
    await button('复用并导出',panel).click()
    const downloaded=page.waitForEvent('download',{timeout:10000})
    await button('领取 XLSX',panel).click()
    assert.equal((await downloaded).suggestedFilename(),'清洗结果.xlsx')
    await panel.getByText(i?/未重复扣次/:/免费试用。/).waitFor()
  }
  const balance=await (await page.request.get(origin+'/api/account/membership')).json()
  assert.deepEqual(balance.trial,{attendance:1,cleaning:0})
  // 同表名同字段的新文件必须重新校验，即使原任务已成功领取。
  const nextBook=XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(nextBook,XLSX.utils.aoa_to_sheet([['姓名','金额'],['批次丙',300]]),'订单')
  await page.getByLabel('选择导入文件').setInputFiles({name:'测试.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(nextBook,{type:'buffer',bookType:'xlsx'}))})
  await page.getByRole('cell',{name:'批次丙'}).waitFor()
  await button('复用并导出',panel).click();await button('领取 XLSX',panel).click()
  await panel.getByText(/本模块试用已用完/).waitFor()
  await page.goto(origin+'/#/attendance?reuse=1')
  const punches=XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(punches,XLSX.utils.aoa_to_sheet([['工号','部门','日期','打卡时间','员工姓名'],['A01','办公室','2026-11-02','09:00','周航'],['A01','办公室','2026-11-02','18:00','周航'],['B02','仓库','2026-11-02','08:00','林悦'],['B02','仓库','2026-11-02','18:00','林悦']]),'打卡')
  await page.getByLabel('选择导入文件').setInputFiles({name:'打卡.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(punches,{type:'buffer',bookType:'xlsx'}))})
  await page.getByLabel('考勤年月').fill('2026-11')
  await button('下一步：确认规则').click()
  const roster=page.locator('.roster')
  const dialog=page.getByRole('dialog')
  await button('预览当前排班',roster).click()
  async function add(period,when,time,scope,employee){
    await button('添加安排',roster).click()
    await dialog.getByRole('button',{name:'适用范围',exact:true}).click()
    for(const choice of (Array.isArray(scope)?scope:[employee?'周航（'+employee+'）':'全体员工'])){
      await dialog.getByRole('checkbox',{name:choice,exact:true}).check()
    }
    await button('完成选择',dialog).click()
    await dialog.getByLabel('生效方式').selectOption(period)
    if(period==='week')await dialog.getByLabel('重复日期').selectOption(when)
    else await dialog.getByLabel('指定日期',{exact:true}).fill(when)
    await dialog.getByLabel('上班时间').fill(time)
    await button('保存并预览',dialog).click()
    await button('关闭',dialog).last().click()
  }
  await button('使用帮助',roster).click()
  await page.getByRole('heading',{name:/周一 08:00、其余工作日/}).waitFor()
  await page.keyboard.press('Escape')
  await add('week','1','08:00')
  await roster.getByLabel('预览日期').fill('2026-11-02')
  assert.match(await roster.locator('tbody tr').first().innerText(),/08:00.*18:00/)
  await roster.getByLabel('预览日期').fill('2026-11-03')
  assert.match(await roster.locator('tbody tr').first().innerText(),/09:00.*18:00/)
  await button('查看与编辑规则',roster).click();await dialog.getByLabel('规则名称').fill('周一早班')
  await button('另存为新规则',dialog).click();await dialog.getByRole('status').waitFor()
  await button('更新原规则',dialog).click();await button('关闭',dialog).last().click()
  await button('返回规则',roster).click();await roster.getByLabel('已保存的规则').selectOption('周一早班')
  await button('复用',roster).click()
  await add('date','2026-11-02','09:00','employee','A01')
  await add('date','2026-11-02','08:30','employee','A01')
  await add('date','2026-11-28','09:00',['办公室','仓库'])
  await button('查看与编辑规则',roster).click()
  const rows=dialog.getByRole('listitem').filter({hasText:'2026-11-28'})
  assert.equal(await rows.count(),2)
  await button('工时预览',rows.filter({hasText:'办公室'})).click()
  await dialog.getByText('周航 · A01').waitFor()
  assert.equal(await dialog.getByText('林悦 · B02').count(),0)
  await button('返回规则',dialog).click()
  await button('编辑',rows.filter({hasText:'办公室'})).click()
  await dialog.getByLabel('上班时间').fill('09:15')
  await button('保存并预览',dialog).click()
  assert.match(await rows.filter({hasText:'仓库'}).innerText(),/09:00/)
  await button('关闭',dialog).last().click()
  assert.equal(await (await page.request.get(origin+'/api/account/membership')).json().then(v=>v.trial.attendance),1)
  await page.setViewportSize({width:390,height:860})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth))
  await page.setViewportSize({width:1440,height:900})
  assert.equal(await button('进入人工核对',roster).isEnabled(),true)
  await button('查看',roster).first().click();assert.match(await dialog.innerText(),/2026-11-30[\s\S]*08:00/);await button('关闭',dialog).last().click()
  await button('进入人工核对',roster).click()
  await button('导出 XLSX').click()
  const report=page.waitForEvent('download',{timeout:15000})
  await button('领取 XLSX').click()
  const workbook=XLSX.read(await readFile(await (await report).path()),{type:'buffer'})
  assert.ok(workbook.SheetNames.includes('工时表') && workbook.SheetNames.includes('考勤明细'))
  assert.deepEqual((await (await page.request.get(origin+'/api/account/membership')).json()).trial,{attendance:0,cleaning:0})
  await page.reload();await page.getByRole('button',{name:/继续最近项目/}).click();await button('导出 XLSX').click()
  const redownload=page.waitForEvent('download');await button('领取 XLSX').click();await redownload
  assert.deepEqual(uiErrors,[])
  console.log('桌面与窄屏商品选择、未开放收款、账号试用、清洗模板重复领取、换表重新校验、考勤排班预览、异常定位、人工核对、刷新再领取通过。')
} catch(e) { if(page)console.error((await page.locator('body').innerText()).slice(-2500));throw e }
finally{await browser?.close();backend.kill();await once(backend,'exit');await rm(directory,{recursive:true,force:true})}
