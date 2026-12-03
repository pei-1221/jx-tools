import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs/promises'
import XLSX from 'xlsx'

export async function checkCleaning(browser, origin, getLog, dest, seed) {
  const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce'})
  const page=await ctx.newPage(), errors=[]
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true})
  page.on('pageerror',e=>errors.push(e.message))
  const fees=[];page.on('request',r=>{if(/\/api\/account\/member/.test(r.url()))fees.push(r.url())});
  page.setDefaultTimeout(8000)
  try {
    await page.goto(origin+'/#/cleaning')
    await page.addLocatorHandler(button('跳过指引'),()=>button('跳过指引').click())
    const data=[['序号','日期','姓名','手机号','金额']]
    for(let i=1;i<=17;i++)data.push([i,i===7?'2024-13-08':i===14?'2024-02-31':'2024/1/'+(i+1),' 张 三 ','13800000001',i===5?'异常金额':'10元'])
    const wb=XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(data),'Sheet3')
    await page.locator('input[type=file]').first().setInputFiles({name:'异常核对.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:XLSX.write(wb,{type:'buffer',bookType:'xlsx'})})
    await button('步骤（0）').waitFor()
    await page.locator('.top-account .top-control').click();await button('登录').click()
    const login=page.getByRole('dialog',{name:'登录 JX TOOLS'}),email='checks@example.test'
    await login.getByLabel('邮箱',{exact:true}).fill(email);await login.getByRole('checkbox').check();await button('获取验证码',login).click();await login.getByRole('status').waitFor()
    await login.getByLabel('验证码',{exact:true}).fill(getLog().split(email+' ').at(-1).match(/^\d{6}/)[0]);await button('登录',login).click();await login.waitFor({state:'hidden'})
    const owner=(await (await ctx.request.get(origin+'/api/account/session')).json()).user.id
    const verify=seed?await seed(owner):null
    if(seed){await assertBadge(button('复用方案'));assert.equal(await button('保存方案').getAttribute('data-jx-free'),null);assert.equal(await button('导出 XLSX').getAttribute('data-jx-free'),null);await page.screenshot({path:path.join(dest,'复用方案角标.png')})}
    const rule=(action,columns,mode='')=>({action,columns,mode,value:'',target:'',extra:'',sheet:'',review:false})
    const plan=[rule('date',['日期'],'YYYY-MM-DD'),rule('removeSpaces',['姓名']),rule('formatPhone',['手机号'],'local'),rule('amount',['金额']),rule('keepColumns',data[0]),rule('required',['日期'])]
    // 模拟升级前账号已保存的六步方案。仅写入隔离的测试浏览器。
    await page.evaluate(({owner,plan})=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('jianxu-d1-project');req.onerror=()=>reject(req.error)
      req.onsuccess=()=>{const db=req.result,tx=db.transaction('projects','readwrite');tx.objectStore('projects').put({cleaning:{'六步清洗':plan}},['reuse',owner]);tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)}
    }),{owner,plan})
    const dialog=page.getByRole('dialog',{name:'复用方案'})
    const open=async()=>{await button('复用方案').click();await dialog.getByLabel('选择方案').waitFor()}
    const step=n=>dialog.locator('.jx-plan-step').nth(n).click()
    const bulk=dialog.getByLabel('本次异常值全部保留原值'),edit=dialog.getByLabel('修正值',{exact:true})
    const shot=async name=>{await page.mouse.move(0,0);await page.evaluate(()=>document.fonts.ready);await dialog.screenshot({path:path.join(dest,name+'.png'),animations:'disabled',caret:'hide'})}
    await open();await step(1);assert.equal(await bulk.isChecked(),false)
    await dialog.getByText(/原表第 8 行/).waitFor();assert(await button('应用前 1 步',dialog).isDisabled())
    await shot('清洗-异常核对');await button('编辑修正',dialog).click();await shot('清洗-编辑修正')
    await edit.fill('2024-22-08');await button('确认修正',dialog).click();await dialog.getByRole('alert').waitFor()
    await edit.fill('2024-01-08');await button('确认修正',dialog).click();await dialog.getByText(/原表第 15 行/).waitFor()
    await button('保留原值',dialog).click();await step(3);assert(await button('应用前 3 步',dialog).isEnabled())
    await step(6);assert(await button('应用前 6 步',dialog).isDisabled());await bulk.check();assert(await button('应用前 6 步',dialog).isEnabled())
    await button('取消',dialog).click();await open();assert.equal(await bulk.isChecked(),false)
    await step(3);await bulk.check();await button('编辑修正',dialog).click();await edit.fill('2024-01-08');await button('确认修正',dialog).click()
    await shot('清洗-应用前三步');await button('应用前 3 步',dialog).click();await button('步骤（3）').waitFor()
    const download=page.waitForEvent('download');await button('导出 XLSX').click()
    const out=XLSX.read(await fs.readFile(await (await download).path()));const rows=XLSX.utils.sheet_to_json(out.Sheets[out.SheetNames[0]],{header:1})
    assert.equal(rows[7][1],'2024-01-08');assert.equal(rows[14][1],'2024-02-31');assert.equal(rows[7][2],'张三');assert.equal(rows[5][4],'异常金额')
    if(verify){await verify();assert.deepEqual(fees,[])}
    assert.deepEqual(errors,[])
  } finally {await ctx.close()}
}

export async function assertBadge(button){
 await button.page().mouse.move(2,2);await button.page().waitForTimeout(220)
 assert.equal(await button.evaluate(el=>getComputedStyle(el).textDecorationLine),'none')
 const measurement=await button.evaluate(el=>{
  const rect=el.getBoundingClientRect(),pseudo=getComputedStyle(el,'::after'),range=document.createRange();
  range.selectNodeContents(el);const text=range.getBoundingClientRect();return {full:rect.width,mainRight:text.right-rect.left,
   badgeLeft:rect.width-1-parseFloat(pseudo.right)-parseFloat(pseudo.width)-((pseudo.boxSizing==='border-box')?0:parseFloat(pseudo.paddingLeft)+parseFloat(pseudo.paddingRight)),
   bg:pseudo.backgroundColor,outer:getComputedStyle(el).backgroundColor,label:el.dataset.jxFree}
 })
 assert.equal(measurement.label,'限免');assert.equal(measurement.bg,'rgb(224, 242, 232)');assert.equal(measurement.outer,'rgb(255, 255, 255)')
 assert(measurement.badgeLeft>=measurement.mainRight,JSON.stringify(measurement))
}
