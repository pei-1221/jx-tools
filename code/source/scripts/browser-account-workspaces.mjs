import { Buffer } from 'node:buffer'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { chromium } from 'playwright'

// 独立端口与临时数据库，仅通过真实界面操作；验证码从本机测试邮件出口读取。
const directory = await mkdtemp(path.join(tmpdir(),'jx-account-check-'))
const port = 5193, base = 'http://127.0.0.1:' + port
const service = spawn(process.execPath,['server/user-account/acceptance.ts','dist',directory,process.argv[2] ?? '../../docs/account'],{
  env:{...process.env,JX_TRIAL_PORT:String(port)},stdio:['ignore','pipe','inherit'] })
let transcript = ''
service.stdout.on('data',chunk => { transcript += chunk.toString() })
await new Promise((resolve,reject) => {
  service.once('exit',code => reject(Error('本机服务退出 ' + code)))
  service.stdout.once('data',resolve)
})
const browser = await chromium.launch({executablePath:process.env.JX_BROWSER_PATH || undefined})
try {
  const ctx = await browser.newContext({viewport:{width:1440,height:900}})
  const page = await ctx.newPage(), errors = []
  ctx.on('page', p => p.on('pageerror',e => errors.push(String(e))))
  page.on('pageerror',e => errors.push(String(e)))
  page.on('dialog',dialog => dialog.accept())
  const privatePayloads = []
  ctx.on('request',r => { if (r.url().includes('/api/account/') && /guest-ledger|account-a-ledger|account-b-ledger|sourceBytes/.test(r.postData() ?? '')) privatePayloads.push(r.url()) })
  const button = (p,name) => p.getByRole('button',{name,exact:true})
  const menu = async (p,item) => { await p.locator('button[aria-controls="top-guest"]').click(); await button(p,item).click() }
  const recent = p => p.getByRole('button',{name:/继续最近项目/})
  const upload = async (p,name) => {
    await p.getByLabel('选择导入文件').setInputFiles({name:name + '.csv',mimeType:'text/csv',buffer:Buffer.from('日期,姓名,金额\n2026-11-01,' + name + ',25')})
    await p.getByText(name + '.csv',{exact:true}).first().waitFor()
  }
  /** 两个标签页在同一浏览器配置中登录，验证码必须从该次发送的邮件中取得。 */
  const login = async (email,changing = false) => {
    await menu(page,changing ? '切换账号' : '登录')
    const dialog = page.getByRole('dialog',{name:changing ? '切换账号' : '登录 JX TOOLS'})
    const send = dialog.getByRole('button',{name:'获取验证码',exact:true})
    await dialog.getByLabel('邮箱',{exact:true}).fill(email)
    assert.equal(await send.isDisabled(),true)
    assert.equal(await dialog.getByRole('checkbox').isChecked(),false)
    const docs = dialog.getByRole('link')
    for (let index=0;index<2;index++) {
      const file = await ctx.request.get(base + await docs.nth(index).getAttribute('href'))
      assert.equal(file.status(),200); assert.match(await file.text(),/JX TOOLS/)
    }
    await dialog.getByRole('checkbox').check()
    const offset = transcript.length
    await send.click()
    await dialog.getByRole('status').waitFor()
    const line = transcript.slice(offset).match(/本机测试验证码\s+(\S+)\s+(\d{6})/)
    assert.equal(line?.[1],email)
    await dialog.getByLabel('验证码',{exact:true}).fill(line[2])
    await dialog.getByRole('button',{name:changing ? '保存并切换' : '登录',exact:true}).click()
    await dialog.waitFor({state:'hidden'})
    await page.locator('button[aria-controls="top-guest"]').filter({hasText:email[0] + '***@example.test'}).waitFor()
  }
  await page.goto(base + '/#/cleaning')
  await button(page,'跳过指引').click()
  await upload(page,'guest-ledger')
  const oldTab = await ctx.newPage()
  await oldTab.goto(base + '/#/cleaning')
  await recent(oldTab).click()
  await oldTab.getByText('guest-ledger.csv',{exact:true}).first().waitFor()
  await login('a@example.test')
  await button(oldTab,'重新打开工作台').waitFor()
  assert.equal(await oldTab.getByText('guest-ledger.csv',{exact:true}).count(),0)
  assert.equal(await recent(page).count(),0)
  await upload(page,'account-a-ledger')
  await oldTab.reload()
  await recent(oldTab).click()
  await oldTab.getByText('account-a-ledger.csv',{exact:true}).first().waitFor()
  await login('b@example.test',true)
  await button(oldTab,'重新打开工作台').waitFor()
  assert.equal(await oldTab.getByText('account-a-ledger.csv',{exact:true}).count(),0)
  assert.equal(await recent(page).count(),0)
  await upload(page,'account-b-ledger')
  await login('a@example.test',true)
  await recent(page).click()
  await page.getByText('account-a-ledger.csv',{exact:true}).first().waitFor()
  await page.reload(); await recent(page).click()
  await page.getByText('account-a-ledger.csv',{exact:true}).first().waitFor()
  await menu(page,'退出账号')
  await page.getByRole('dialog').getByRole('button',{name:'退出账号',exact:true}).click()
  await recent(page).click()
  await page.getByText('guest-ledger.csv',{exact:true}).first().waitFor()
  // 用第二个模块验证同一账号空间在跨工具恢复时也生效。
  await page.goto(base + '/#/attendance')
  const skip = page.getByRole('button',{name:/跳过/}).first()
  if (await skip.isVisible()) await skip.click()
  await upload(page,'guest-attendance')
  await login('b@example.test')
  await recent(page).click()
  await page.getByText('account-b-ledger.csv',{exact:true}).first().waitFor()
  assert.equal(await page.getByText('guest-attendance.csv',{exact:true}).count(),0)
  await menu(page,'退出账号')
  await page.getByRole('dialog').getByRole('button',{name:'退出账号',exact:true}).click()
  await recent(page).click()
  await page.getByText('guest-attendance.csv',{exact:true}).first().waitFor()
  await page.goBack()
  assert.equal(await page.getByText('account-a-ledger.csv',{exact:true}).count(),0)
  assert.deepEqual(errors,[]); assert.deepEqual(privatePayloads,[])
  process.stdout.write('PASS: guest/A/B, session restore, old tabs, back, unchecked consent, legal texts and project payload isolation.')
} finally { await browser.close(); service.kill(); await rm(directory,{recursive:true,force:true}) }
