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
  await page.getByRole('heading',{name:'会员与次包'}).waitFor()
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth))
    await button('数据清洗').click()
    await button('购买数据清洗次包').click()
    await trial.getByText('数据清洗专用 · 3 次 · 长期有效').waitFor()
    await trial.getByText('收款暂未开放。').waitFor()
    await button('返回',trial).click()
    for(const [name,price] of [['购买月卡','¥49'],['购买季卡','¥99']]){
      await button(name).click();await trial.getByText(price,{exact:true}).waitFor();await button('返回',trial).click()
    }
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
  XLSX.utils.book_append_sheet(punches,XLSX.utils.aoa_to_sheet([['工号','部门','日期','打卡时间'],['A01','办公室','2026-11-02','09:00'],['A01','办公室','2026-11-02','18:00'],['B02','仓库','2026-11-02','08:00'],['B02','仓库','2026-11-02','18:00']]),'打卡')
  await page.getByLabel('选择导入文件').setInputFiles({name:'打卡.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(punches,{type:'buffer',bookType:'xlsx'}))})
  await page.getByLabel('考勤年月').fill('2026-11')
  await button('下一步：确认规则').click()
  await panel.getByLabel('此班次适用').selectOption('department')
  for(const department of ['办公室','仓库']){
    await panel.getByLabel('选择部门或员工').selectOption(department)
    await button('加入当前班次',panel).click()
  }
  await panel.getByLabel('模板名称').fill('两部门考勤')
  await button('保存当前设置',panel).click();await panel.getByText(/模板已保存/).waitFor()
  await button('复用并导出',panel).click()
  const report=page.waitForEvent('download',{timeout:15000})
  await button('领取 XLSX',panel).click()
  const saved=await report
  const workbook=XLSX.read(await readFile(await saved.path()),{type:'buffer'})
  assert.ok(workbook.SheetNames.includes('1-工时表') && workbook.SheetNames.includes('2-工时表'))
  assert.deepEqual((await (await page.request.get(origin+'/api/account/membership')).json()).trial,{attendance:0,cleaning:0})
  assert.deepEqual(uiErrors,[])
  console.log('桌面与窄屏商品选择、未开放收款、账号试用、清洗模板重复领取、换表重新校验、两个部门一次领取通过。')
} catch(e) { if(page)console.error((await page.locator('body').innerText()).slice(-2500));throw e }
finally{await browser?.close();backend.kill();await once(backend,'exit');await rm(directory,{recursive:true,force:true})}
