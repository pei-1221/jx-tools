import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { chromium } from 'playwright'

const base = 'http://127.0.0.1:5198'
const dir = await mkdtemp(path.join(tmpdir(),'jx-account-flows-'))
const server = spawn(process.execPath,['server/user-account/acceptance.ts','dist',dir,process.argv[2] ?? '../../docs/account'],{
  env:{...process.env,JX_TRIAL_PORT:'5198'},stdio:['ignore','pipe','inherit'],
})
let mail = ''
server.stdout.on('data',chunk => { mail += chunk.toString() })
const currentPassword='first browser test password', updatedPassword='updated browser test password', recoveryPassword='recovered browser test password'
const email='preview@example.test', replacement='other@example.test'
let browser
try {
  await once(server.stdout,'data')
  browser = await chromium.launch({executablePath:process.env.JX_BROWSER_PATH || undefined})
  const first=await browser.newContext({viewport:{width:1440,height:900}})
  const second=await browser.newContext({viewport:{width:390,height:844}})
  const page=await first.newPage(), mobile=await second.newPage()
  for(const p of [page,mobile]) {p.setDefaultTimeout(8000);await p.goto(base)}
  const button=(p,name)=>p.getByRole('button',{name,exact:true})
  const modal=p=>p.getByRole('dialog')
  /** 从真实导航入口打开账号菜单，确保移动端也能进入设置。 */
  async function menu(p,label) {
    await p.locator('button[aria-controls="top-guest"]').click()
    if(label==='账号设置') await p.getByRole('link',{name:label,exact:true}).click()
    else await button(p,label).click()
  }
  /** 仅读取本机测试传输返回的一封邮件，校验对应的邮箱后填入页面。 */
  async function code(p,label,addr) {
    const start=mail.length, dialog=modal(p)
    const input=dialog.getByLabel(label,{exact:true})
    const row=dialog.locator('.jx-code-row').filter({has:p.getByLabel(label,{exact:true})})
    await row.getByRole('button',{name:'获取验证码',exact:true}).click()
    await row.getByRole('button',{name:/秒后重发/}).waitFor()
    const messages=mail.slice(start).match(/本机测试验证码\s+(\S+)\s+(\d{6})/)
    assert.equal(messages?.[1],addr)
    await input.fill(messages[2])
  }
  async function login(p,addr,pass='') {
    await menu(p,'登录')
    const dlg=modal(p)
    if(pass) await button(dlg,'密码登录').click()
    await dlg.getByLabel('邮箱',{exact:true}).fill(addr)
    await dlg.getByRole('checkbox').check()
    if(pass) await dlg.getByLabel('密码',{exact:true}).fill(pass)
    else await code(p,'验证码',addr)
    await button(dlg,'登录').click()
    await dlg.waitFor({state:'hidden'})
  }
  const state=async(p)=>(await (await p.request.get(base+'/api/account/session')).json()).user
  const settings=async(p)=>{await menu(p,'账号设置');await p.getByRole('heading',{name:'账号设置',exact:true}).waitFor()}
  const saved=async(p)=>{await button(modal(p),'保存').click();await modal(p).waitFor({state:'hidden'})}
  await login(page,email)
  const id=(await state(page)).id
  await settings(page)
  await button(page,'设置密码').click()
  await modal(page).getByLabel('新密码').fill(currentPassword)
  await code(page,'邮箱验证码（pr***@example.test）',email)
  await saved(page)
  await login(mobile,email,currentPassword)
  await settings(mobile)
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=globalThis.innerWidth),true)
  await button(page,'修改密码').click()
  await modal(page).getByLabel('当前密码').fill(currentPassword)
  await modal(page).getByLabel('新密码').fill(updatedPassword)
  await saved(page)
  assert.equal(await state(mobile),null)
  await mobile.reload()
  await login(mobile,email,updatedPassword)
  await page.reload()
  await button(page,'退出其他设备').click()
  await button(modal(page),'确认退出').click()
  await modal(page).waitFor({state:'hidden'})
  assert.equal(await state(mobile),null)
  await mobile.reload()
  await menu(mobile,'登录')
  let dlg=modal(mobile)
  await button(dlg,'密码登录').click()
  await button(dlg,'忘记密码？').click()
  await dlg.getByLabel('邮箱',{exact:true}).fill(email)
  await dlg.getByRole('checkbox').check()
  await code(mobile,'重置密码专用验证码',email)
  await dlg.getByLabel('新密码').fill(recoveryPassword)
  await button(dlg,'重置密码').click()
  await dlg.getByText('密码已重置，请使用新密码登录。').waitFor()
  assert.equal(await state(page),null)
  await dlg.getByLabel('密码',{exact:true}).fill(recoveryPassword)
  await button(dlg,'登录').click()
  await dlg.waitFor({state:'hidden'})
  await settings(mobile)
  await button(mobile,'更换邮箱').click()
  dlg=modal(mobile)
  await dlg.getByLabel('新邮箱',{exact:true}).fill(replacement)
  await code(mobile,'原邮箱验证码（pr***@example.test）',email)
  await code(mobile,'新邮箱验证码',replacement)
  await saved(mobile)
  assert.equal((await state(mobile)).id,id)
  await button(mobile,'注销账号').click()
  assert.equal(await modal(mobile).getByRole('checkbox').isChecked(),false)
  assert.equal(await button(modal(mobile),'确认注销').isDisabled(),true)
  await modal(mobile).getByRole('checkbox').check()
  await code(mobile,'邮箱验证码（ot***@example.test）',replacement)
  await button(modal(mobile),'确认注销').click()
  await modal(mobile).waitFor({state:'hidden'})
  assert.equal(await state(mobile),null)
  await login(mobile,replacement)
  assert.notEqual((await state(mobile)).id,id)
  process.stdout.write('通过桌面与窄屏的验证码注册、设置密码、密码登录、改密、退出其他设备、找回、双邮箱换绑、注销及重新注册。\n')
} finally {
  await browser?.close()
  if(server.exitCode===null){const exited=once(server,'exit');server.kill();await exited}
  await rm(dir,{recursive:true,force:true})
}
