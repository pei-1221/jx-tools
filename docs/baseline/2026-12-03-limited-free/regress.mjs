import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {checkBackup} from './check-backup.mjs'
import {checkCleaning} from './free-clean.mjs'
import {checkPendingGuide} from './pending-check.mjs'
import {unzipSync} from 'fflate'
import {PNG} from 'pngjs'
import pixelmatch from 'pixelmatch'
import XLSX from 'xlsx'
import {chromium} from 'playwright-core'

import {assertBadge} from './free-clean.mjs'
const home=path.dirname(fileURLToPath(import.meta.url))
const approved='70f77b8d5c7eef941e64eaa293361bc4114d84e9e398dcc0c123a4bac9dba8a7'
const [baseZip,candidateZip]=process.argv.slice(2)
if(!baseZip || !candidateZip) throw Error('请提供 12 月 3 日限免 B 款已验收 ZIP 和待测 ZIP。')
const work=await fs.mkdtemp(path.join(os.tmpdir(),'jx-baseline-'))
const output=await fs.mkdtemp(path.join(home,'核对结果-'))
const failures=[]
const hashes={}
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex')
const result={环境:{视口:'1912 × 948',系统:os.platform()},压缩包:hashes,视觉:[],功能:{},差异:failures}
const browser=await chromium.launch(process.env.JX_BROWSER?{executablePath:process.env.JX_BROWSER}:{channel:'msedge'})
result.环境.浏览器=browser.version()
const shotNames=['01-考勤导入页','02-数据源与年月','03-确认规则','04-新增规则','05-指定日期多时段','06-每周重复保存方式','07-核对与补充','08-查看规则','09-报表预览','10-同名项目恢复','11-临时调班','12-跨月复用','13-项目管理']
async function checkPanel(browser,origin,getLog,dest){
 const rights='限免'
const ctx=await browser.newContext({viewport:{width:1912,height:948},locale:'zh-CN',timezoneId:'Asia/Shanghai',acceptDownloads:true})
const page=await ctx.newPage()
const problems=[];page.on('pageerror',e=>problems.push(e.message));page.setDefaultTimeout(6000)
const btn=(name,root=page)=>root.getByRole('button',{name,exact:true})
const ui=async()=>console.log((await page.locator('body').ariaSnapshot()).slice(-3300))
const fixture='游客接续流水.csv'

let email='panel.a@example.test'
async function login(){
 await page.locator('.top-account .top-control').click();await btn('登录').click()
 const d=page.getByRole('dialog',{name:'登录 JX TOOLS'})
 await d.getByLabel('邮箱',{exact:true}).fill(email);await d.getByRole('checkbox').check()
 await btn('获取验证码',d).click();await d.getByRole('status').waitFor()
 const text=getLog()
 const otp=text.split(email+' ').at(-1).match(/^\d{6}/)[0]
 await d.getByLabel('验证码',{exact:true}).fill(otp);await btn('登录',d).click()
 await d.waitFor({state:'hidden'});const result=await (await ctx.request.get(origin+'/api/account/session')).json()
 assert(result.user?.id);console.log('登录后会话已关联账号')
}
const rows=()=>page.getByRole('table').locator('tbody tr').allTextContents()
const menu=()=>page.getByRole('button',{name:'单位 列操作'}).click()
try{
 await page.goto(origin+'/#/cleaning');await page.addLocatorHandler(btn('跳过指引'),()=>btn('跳过指引').click())
 assert.equal((await (await ctx.request.get(origin+'/api/account/session')).json()).user,null)
 await page.locator('input[type=file]').first().setInputFiles({name:fixture,mimeType:'text/csv',buffer:Buffer.from('\uFEFF单位,金额\r\n甲商店,180\r\n乙商店,420\r\n甲商店,180\r\n')})
 await page.getByText(fixture,{exact:true}).waitFor();console.log(await rows())
 await menu();await btn('按此列去重').click();await btn('应用').click();await btn('步骤（1）').waitFor()
 const cleaned=['甲商店180','乙商店420']
 assert.deepEqual(await rows(),cleaned)
 await login();await btn('步骤（1）').waitFor()
 if(await btn('保存方案').count()){
   await btn('保存方案').click();const save=page.getByRole('dialog',{name:'保存方案'});await save.getByLabel('方案名称').fill('流水整理');await btn('保存',save).click();await save.waitFor({state:'hidden'})
 }else{
 await page.getByText('一键复用清洗步骤',{exact:true}).click();await page.getByLabel('模板名称').fill('流水整理');await btn('保存当前设置').click();await page.getByText('模板已保存到当前账号的本机工作区。').waitFor()
 }
 const open=async()=>{await page.locator('.top-account .top-control').click();await page.getByRole('dialog',{name:'个人面板'}).waitFor()}
 const panel=page.locator('.jx-personal-drawer');
 const snapshot=async name=>{
   await page.mouse.move(0,100);await page.evaluate(()=>document.fonts.ready)
   // Wait for hover-out styles to finish before capturing the drawer.
   await panel.evaluate(async el => {
     await new Promise(requestAnimationFrame)
     await Promise.all(el.getAnimations({subtree:true}).filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(()=>{})))
     await new Promise(requestAnimationFrame)
   })
   await panel.screenshot({path:path.join(dest,name+'.png'),animations:'disabled',caret:'hide'})
 };const by=(name)=>panel.getByRole('button',{name})
 await open();await by(/清洗方案.*1 个/).waitFor();await panel.getByText(rights,{exact:true}).first().waitFor()
 assert.equal(await panel.getByText(rights,{exact:true}).count(),2)
 await snapshot('个人面板-首页')
 await by(/清洗方案/).click();await by(/流水整理.*1 步/).click();await panel.getByText('按此列去重',{exact:true}).waitFor()
 assert.match(await panel.innerText(),/单位/);await snapshot('个人面板-清洗大纲');await by(/流水整理/).click();assert.equal(await panel.getByRole('list').count(),0)
 await by('返回个人面板').click();await by('修改密码').click();await page.getByRole('dialog',{name:'设置密码'}).waitFor()
 await page.getByRole('dialog',{name:'设置密码'}).getByRole('button',{name:'关闭',exact:true}).first().click()
 await by('关闭个人面板').click()
 await page.goto(origin+'/#/attendance');await page.getByLabel('选择导入文件').setInputFiles(path.join(home,'样表','11月','考勤.csv'));const replace=page.getByRole('dialog',{name:'更换考勤文件'});if(await replace.isVisible())await btn('更换文件',replace).click()
 await page.getByLabel('考勤年月').fill('2026-11');await btn('下一步：确认规则').click();await btn('四次打卡').click()
 await btn('排班方案').click();const roster=page.getByRole('dialog',{name:'排班方案'})
 await btn('保存本月规则',roster).click();await roster.getByLabel('方案名称').fill('常规工作日');await btn('保存方案',roster).click()
 await roster.getByRole('heading',{name:'常规工作日'}).waitFor();await roster.getByRole('button',{name:'关闭',exact:true}).first().click()
 await open();await by(/考勤方案.*1 个/).click();await by(/常规工作日/).click();assert.match(await panel.innerText(),/四次打卡/);assert.match(await panel.innerText(),/09:00/);await snapshot('个人面板-考勤大纲')
 await page.setViewportSize({width:390,height:844});assert((await panel.boundingBox()).width<=390);await by('返回个人面板').click();await by('退出账号').click();await btn('退出账号',page.getByRole('dialog')).click();await btn('访客').waitFor()
 email='panel.b@example.test';await login();await open();await by(/考勤方案.*0 个/).waitFor();await by(/清洗方案.*0 个/).click();await panel.getByText('暂无清洗方案').waitFor();assert.deepEqual(problems,[]);console.log('PASS 真实方案创建、账号权益、两类列表、展开收起、设置密码入口、退出确认、窄屏、账号隔离')
 }finally{await ctx.close()}
}
async function seed(root,owner){
 const {Store}=await import(pathToFileURL(path.join(root,'server/store.ts')).href)
 const store=new Store(path.join(root,'test-state/accounts.sqlite'),await fs.readFile(path.join(root,'test-state/local.key'),'utf8'))
 const wallet={memberUntil:0,trial:{attendance:0,cleaning:0},packs:{attendance:0,cleaning:0}}
 store.put('member-wallet',owner,wallet);store.close()
 return async()=>{const db=new Store(path.join(root,'test-state/accounts.sqlite'),await fs.readFile(path.join(root,'test-state/local.key'),'utf8'))
 try{const actual=db.get('member-wallet',owner);assert.deepEqual(actual,wallet);assert.equal(db.list('member-receipt').length,0);return actual}finally{db.close()}}
}
async function run(zip,label){
 const buf=await fs.readFile(zip)
 hashes[label]=sha(buf)
 if(label==='基线' && hashes[label]!==approved) throw Error('基线包 SHA-256 不符')
 const pageFile=unzipSync(buf,{filter:entry=>entry.name==='dist/index.html'})['dist/index.html']
 const tags=[...new TextDecoder().decode(pageFile).matchAll(/<script type="application\/json" id="jx-published-help">([\s\S]*?)<\/script>/g)]
 assert.equal(tags.length,1,'考勤使用帮助快照数量')
 assert.equal(sha(tags[0][1]),'d6c3edbd16ff3609ba0c4d940df28792ca61360c6e45a9bf4777296856d21594','考勤帮助正文和配图')
 const root=path.join(work,label), dest=path.join(output,label)
 await fs.mkdir(dest,{recursive:true})
 for(const [name,bytes] of Object.entries(unzipSync(buf,{filter:e=>/^(dist\/|docs\/account\/|server\/|package\.json$)/.test(e.name)}))){
  const file=path.resolve(root,name)
  if(!file.startsWith(root+path.sep)||name.includes('\\')||name.endsWith('/'))continue
  await fs.mkdir(path.dirname(file),{recursive:true}); await fs.writeFile(file,bytes)
 }
 const net=await import('node:net'),probe=net.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening')
 const port=probe.address().port;await new Promise(ok=>probe.close(ok))
 const api=spawn(process.execPath,['server/user-account/acceptance.ts','dist','test-state','docs/account'],{cwd:root,env:{...process.env,JX_TRIAL_PORT:String(port)}})
 let log='';api.stdout.on('data',b=>log+=b);api.stderr.on('data',()=>{})
 const ctx=await browser.newContext({viewport:{width:1912,height:948},deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'})
 const memberHits=[];ctx.on('request',r=>{if(/\/api\/account\/member/.test(r.url()))memberHits.push(r.url())});
 const page=await ctx.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message)); page.on('dialog',d=>d.accept())
 const checks=result.功能[label]=[]
 const btn=(name,s=page)=>s.getByRole('button',{name,exact:true})
 const shot=async n=>{
   await page.mouse.move(1880,925)
   await page.evaluate(()=>document.fonts.ready)
   await page.waitForTimeout(1000)
   await page.evaluate(()=>Array.from(document.querySelectorAll('button')).find(el=>el.textContent.trim()==='跳过指引' && el.getClientRects().length)?.click())
   await page.evaluate(()=>window.scrollTo({top:0,left:0,behavior:'instant'}))
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
   let injected
   if(n===1 && label==='待测' && process.argv.includes('--simulate')) injected=await page.addStyleTag({content:'.top-header {display:block!important}'})
   await page.screenshot({path:path.join(dest,shotNames[n-1]+'.png'),fullPage:true,animations:'disabled',caret:'hide'})
   if(n===1){const h=await page.locator('.top-header').boundingBox(); if(Math.round(h.height)!==53) failures.push(label+' 顶栏高度 '+h.height)}
   if(injected) await injected.evaluate(e=>e.remove())
 }
 try{
  for(let i=0;i<100&&!log.includes('http://');i++){if(api.exitCode!==null)throw Error('本地验收服务启动失败');await new Promise(r=>setTimeout(r,100))}
  await page.goto('http://127.0.0.1:'+port+'/#/attendance');page.setDefaultTimeout(8000)
  await page.addLocatorHandler(btn('跳过指引'),()=>btn('跳过指引').click())
  await page.locator('.project-import-zone').waitFor();await shot(1)
  await page.locator('.top-account .top-control').click();await btn('登录').click()
  const login=page.getByRole('dialog',{name:'登录 JX TOOLS'})
  for(const width of [1912,390]){
   await page.setViewportSize({width,height:width===390?844:948})
   for(const name of ['验证码登录','密码登录']){
    const tab=btn(name,login)
    await tab.click({position:{x:6,y:6}})
    assert.equal(await tab.getAttribute('aria-pressed'),'true')
    await page.mouse.move(0,0)
    await page.evaluate(()=>document.fonts.ready)
    await page.screenshot({path:path.join(dest,'登录-'+width+'-'+name+'.png'),animations:'disabled',caret:'hide'})
   }
  }
  await page.setViewportSize({width:1912,height:948})
  await login.getByRole('button',{name:/验证码登录/}).click();await login.getByLabel('邮箱',{exact:true}).fill('a@example.test');await login.getByRole('checkbox').check()
  await btn('获取验证码',login).click();await login.getByRole('status').waitFor()
  await login.getByLabel('验证码',{exact:true}).fill(log.match(/a@example\.test\s+(\d{6})/)[1]);await btn('登录',login).click();await login.waitFor({state:'hidden'})
  let verifyWallet,owner
  {
   const session=await (await ctx.request.get('http://127.0.0.1:'+port+'/api/account/session')).json()
   owner=session.user.id;verifyWallet=await seed(root,owner)
   const catalog=await ctx.newPage();await catalog.goto('http://127.0.0.1:'+port+'/#/services')
   const free=catalog.locator('.jx-free-page');await free.waitFor()
   assert.equal(await free.locator('article').count(),2);assert.equal(await free.getByRole('link',{name:'进入工具'}).count(),2)
   assert.deepEqual(await free.getByRole('link').evaluateAll(ns=>ns.map(n=>n.hash)),['#/cleaning','#/attendance'])
   const nav=catalog.locator('.top-nav .jx-free-nav')
   for(const width of [1912,1280,701,700,390]){
    await catalog.setViewportSize({width,height:948})
    for(const state of ['普通','悬停','焦点','选中']){
     await catalog.goto('http://127.0.0.1:'+port+'/#/'+(state==='选中'?'services':'cleaning'))
     await nav.waitFor()
     await catalog.getByRole('button',{name:'跳过指引',exact:true}).click({timeout:100}).catch(()=>{})
     await catalog.mouse.move(0,150);await nav.evaluate(el=>el.blur())
     if(state==='悬停')await nav.hover()
     if(state==='焦点')await nav.focus()
     if(state==='选中')assert.equal(await nav.getAttribute('aria-current'),'page')
     assert.equal(await nav.evaluate(el=>getComputedStyle(el).textDecorationLine),'none')
     const offset=await nav.evaluate(el=>{
      const range=document.createRange();range.selectNodeContents(el)
      const text=range.getBoundingClientRect(),link=el.getBoundingClientRect()
      return (text.left+text.right-link.left-link.right)/2
     })
     assert(Math.abs(offset)<0.1,'顶部「限免」未居中：'+width+' '+state+' '+offset)
    }
   }
   await catalog.setViewportSize({width:1912,height:948})
   assert(!/购买|试用|价格|¥/.test(await free.innerText()));await catalog.screenshot({path:path.join(dest,'限免页.png')});await catalog.close()
  }
  const upload=m=>page.getByLabel('选择导入文件').setInputFiles(path.join(home,'样表',m+'月','考勤.csv'))
  await upload('11');await page.getByLabel('考勤年月').fill('2026-11');await shot(2)
  await btn('下一步：确认规则').click();await btn('新增规则').waitFor();await shot(3)
  const d=page.locator('.roster-editor-dialog')
  await btn('新增规则').click();await d.waitFor();await shot(4)
  const scope=async()=>{await btn('适用范围',d).click();await page.getByRole('checkbox',{name:'全体员工'}).check();await btn('完成选择',page.locator('.jx-scope-panel')).click()}
  await d.getByLabel('安排方式').selectOption('transfer');await shot(11);await d.press('Escape');await d.waitFor({state:'hidden'});await btn('新增规则').click();
  await scope();await btn('指定日期',d).click();await btn('2026-11-02').click();await btn('完成选择',page.locator('.rule-date-panel')).click()
  await d.getByRole('button',{name:/添加时段/}).click()
  await d.getByLabel('时段 2 类型',{exact:true}).selectOption('rest')
  for(const [n,a,b] of [[1,'09:00','11:00'],[2,'11:00','18:00']]){
   await d.getByLabel('时段 '+n+' 开始时间',{exact:true}).fill(a)
   await d.getByLabel('时段 '+n+' 结束时间',{exact:true}).fill(b)
  }
  assert(await d.getByRole('radio',{name:'仅用于本次'}).isChecked())
  assert(await d.getByRole('radio',{name:'更新原规则'}).isDisabled())
  assert(await d.getByRole('radio',{name:'另存为新规则'}).isDisabled())
  await shot(5);await btn('保存并预览',d).click();await d.waitFor({state:'hidden'})
  await btn('新增规则').click();await scope();await d.getByLabel('安排方式').selectOption('week');await d.getByLabel('重复日期').selectOption('2')
  await d.getByLabel('当天安排').selectOption('work')
  await d.getByLabel('上班时间',{exact:true}).fill('08:30');await d.getByLabel('下班时间',{exact:true}).fill('17:30')
  await d.getByRole('radio',{name:'另存为新规则'}).check();await d.getByLabel('新规则名称').fill('周二班次')
  await shot(6);await btn('保存并预览',d).click();await d.waitFor({state:'hidden'})
  const week=page.getByRole('row').filter({hasText:'每周二'}).last();await btn('编辑',week).click()
  await d.getByRole('radio',{name:'更新原规则'}).check();await d.getByLabel('上班时间',{exact:true}).fill('08:45')
  await btn('保存并预览',d).click();await d.waitFor({state:'hidden'});assert.match(await week.innerText(),/08:45/)
  checks.push('指定日期上班与排休、三种保存操作及周二班次编辑回读')
  const plans=page.getByRole('dialog',{name:'排班方案'})
  await btn('排班方案').click();await btn('保存本月规则',plans).click()
  await plans.getByLabel('方案名称').fill('十一月核对样例')
  await plans.getByRole('checkbox',{name:'同时保存本月单次安排'}).check()
  await btn('保存方案',plans).click();await plans.getByRole('heading',{name:'十一月核对样例'}).waitFor()
  await plans.getByRole('button',{name:'关闭',exact:true}).first().click()
  await page.getByRole('button',{name:/确认规则.*核对/}).last().click();await btn('开始核对').waitFor();await shot(7)
  const strip=page.locator('.review-file-strip');await btn('查看规则',strip).click()
  const rules=page.locator('.roster-list-dialog');await rules.waitFor();assert.match(await rules.innerText(),/上班 2 小时.*排休 7 小时/);await shot(8);await rules.press('Escape')
  await btn('预览报表').click()
  const downloadButton=page.getByRole('button',{name:/下载 XLSX/}).last()
  await downloadButton.waitFor(); await downloadButton.focus();await shot(9)
  const wait=page.waitForEvent('download');await downloadButton.click();assert.equal(await btn('领取 XLSX').count(),0)
  const out=await wait;const file=path.join(dest,'考勤导出.xlsx');await out.saveAs(file)
  await btn('返回核对与补充').click()
  const wb=XLSX.read(await fs.readFile(file),{type:'buffer'});const payload=Object.fromEntries(wb.SheetNames.map(n=>[n,XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:null})]))
  assert.deepEqual(wb.SheetNames,['使用说明','考勤明细','工时表','天数统计']);assert(JSON.stringify(payload['考勤明细']).includes('员工甲'))
  const row=payload['工时表'].find(r=>r[0]==='A01');assert.deepEqual([row[3],row[5],row[18]],[188,2,7]);
  await fs.writeFile(path.join(dest,'导出值.json'),JSON.stringify(payload,null,2));checks.push('查看规则与工时、预览并导出四张工作表')
  await btn('数据与项目',strip).click();await btn('备份项目').waitFor();await shot(13);await btn('备份项目').click()
  const b=page.getByRole('dialog',{name:'备份项目'});const down=page.waitForEvent('download');await btn('下载普通备份',b).click();await (await down).saveAs(path.join(root,'nov.jx'))
  await btn('更换文件',strip).click();await upload('10')
  const cf=page.getByRole('dialog',{name:'更换考勤文件'});await btn('更换文件',cf).click()
  await page.getByLabel('考勤年月').fill('2026-10');await btn('下一步：确认规则').click()
  await btn('排班方案').click();await plans.getByRole('button',{name:/十一月核对样例/}).click()
  await btn('应用到本月',plans).click();await plans.getByRole('heading',{name:'应用排班方案'}).waitFor()
  assert.match(await plans.innerText(),/单次安排/)
  await plans.locator('.jx-once-item').getByRole('checkbox').check()
  await plans.getByLabel('生效日期').fill('2026-10-02')
  await assertBadge(plans.getByRole('button',{name:'应用到本月',exact:true}));
  await shot(12);await btn('应用到本月',plans).click();await plans.waitFor({state:'hidden'})
  const octoberRule=page.getByRole('row').filter({hasText:'指定日期排班'}).filter({hasText:/10 月 2 日|10月2日|10-02/})
  await octoberRule.first().waitFor()
  checks.push('打开临时调班，将11月保存的单次安排应用至10月2日并回读')
  await btn('数据与项目',strip).click();await btn('恢复项目').click()
  const restore=page.getByRole('dialog',{name:'恢复项目'});await restore.locator('input[type=file]').setInputFiles(path.join(root,'nov.jx'))
  await btn('恢复此项目',restore).waitFor();const text=await restore.innerText();assert.match(text,/当前打开[\s\S]*考勤\.csv[\s\S]*2026\s*年\s*10\s*月/); await shot(10)
  await btn('恢复此项目',restore).click();await restore.waitFor({state:'hidden'})
  const restored=await page.locator('main').innerText();assert.match(restored,/2026\s*年\s*11\s*月|2026-11/);checks.push('10月与11月同名考勤文件，备份后恢复11月')
  assert.deepEqual(errors,[])
  for(const days of [0,1]) checks.push(await checkPendingGuide(browser, page.url().split('#')[0]+'#/attendance', days))
  await checkBackup(browser,'http://127.0.0.1:'+port,home,dest)
  checks.push('考勤与清洗同名来源、默认选择、空选禁用、普通与加密备份实际恢复')
  await checkCleaning(browser,'http://127.0.0.1:'+port,()=>log,dest,id=>seed(root,id))
  checks.push('异常日期逐项保留与修正、预览及批量选择、前三步应用与导出逐格核对')
  await checkPanel(browser,'http://127.0.0.1:'+port,()=>log,dest)
  if(verifyWallet){
   const origin='http://127.0.0.1:'+port,headers={origin};const post=(context,action,id)=>context.request.post(origin+'/api/account/'+action,{headers,data:{module:'attendance',owner:id,task:'b'.repeat(64)}})
   const before=await verifyWallet()
   for(const action of ['member-start','member-renew','member-claim','member-claim','member-cancel']){
    const res=await post(ctx,action,owner);assert.equal(res.status(),200);assert.equal((await res.json()).source,'free')
   }
   assert.equal((await post(ctx,'member-start','another-account')).status(),409)
   const fresh=await browser.newContext();assert.equal((await post(fresh,'member-start',owner)).status(),401);await fresh.close()
   assert.deepEqual(await verifyWallet(),before);assert.deepEqual(memberHits,[])
   checks.push('零试用零次包账号完成清洗及考勤；按钮角标实测；旧客户端重复领取与跨账号保护；前端没有余额或结算请求')
  }
  checks.push('个人面板两级导航、真实清洗与考勤方案及大纲、账号设置、窄屏和双账号隔离')
 }catch(e){await page.screenshot({path:path.join(dest,'中断现场.png')}).catch(()=>{});console.error((await page.locator('body').innerText()).slice(-900));throw e}
 finally{await ctx.close();if(api.exitCode===null&&api.signalCode===null){const ended=once(api,'exit');api.kill();await ended}}
}
try{
 await run(baseZip,'基线');await run(candidateZip,'待测')
 for(const n of [...shotNames,'备份文件选择','清洗-异常核对','清洗-编辑修正','清洗-应用前三步','个人面板-首页','个人面板-清洗大纲','个人面板-考勤大纲',...[1912,390].flatMap(w=>['验证码登录','密码登录'].map(t=>'登录-'+w+'-'+t))]){
  const png=async label=>PNG.sync.read(await fs.readFile(path.join(output,label,n+'.png')))
  const a=await png('基线'),b=await png('待测')
  if(a.width!==b.width||a.height!==b.height){failures.push(n+' 整页尺寸变化');result.视觉.push({场景:n,尺寸:[a.width,a.height,b.width,b.height]});continue}
  const diff=new PNG({width:a.width,height:a.height})
  const pixels=pixelmatch(a.data,b.data,diff.data,a.width,a.height,{threshold:0.1})
  const identical=a.data.equals(b.data)
  result.视觉.push({场景:n,逐像素相同:identical,可见差异像素:pixels});if(!identical){failures.push(n);await fs.writeFile(path.join(output,n+'-差异.png'),PNG.sync.write(diff))}
 }
 const data=await Promise.all(['基线','待测'].map(n=>fs.readFile(path.join(output,n,'导出值.json'),'utf8')))
 if(data[0]!==data[1])failures.push('导出单元格差异')
}catch(e){failures.push(String(e));console.error(e)}
finally{await browser.close();await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:250});await fs.writeFile(path.join(output,'核对结果.json'),JSON.stringify(result,null,2))}
console.log('结果目录',output);console.log(failures.length?'未通过':'通过',failures);process.exitCode=failures.length?1:0
