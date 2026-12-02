import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'

export async function checkBackup(browser,origin,home,dest){
 const page=await browser.newPage({viewport:{width:1500,height:900},acceptDownloads:true}),errors=[]
 try {
 page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept())
 const button=(name,p=page)=>p.getByRole('button',{name,exact:true})
 await page.goto(origin+'/#/cleaning')
 await page.addLocatorHandler(button('跳过指引'),()=>button('跳过指引').click())
 const name='同名测试.csv', cleanText='姓名,金额\n单独清洗标记,87654\n'
 await page.getByLabel('选择导入文件').setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from('\uFEFF'+cleanText)})
 await button('步骤（0）').waitFor()
 await page.goto(origin+'/#/attendance')
 await page.getByLabel('选择导入文件').setInputFiles({name,mimeType:'text/csv',buffer:await fs.readFile(path.join(home,'样表','11月','考勤.csv'))})
 await page.getByLabel("考勤年月").waitFor()
 const menu=button('数据与项目'), backup=button('备份项目'), dlg=page.getByRole('dialog',{name:'备份项目'})
 async function openBackup(){
  if(!await backup.isVisible())await menu.click()
  await backup.click()
  await dlg.getByRole('checkbox').first().waitFor()
 }
 await openBackup()
 const checks=dlg.getByRole('checkbox')
 assert.equal(await checks.count(),2)
 const current=dlg.locator('label').filter({hasText:'当前文件'}).getByRole('checkbox')
 const other=dlg.locator('label').filter({hasText:'数据清洗文件'}).getByRole('checkbox')
 assert(await current.isChecked());assert.equal(await other.isChecked(),false)
 await current.uncheck();assert(await button('下载普通备份',dlg).isDisabled());await current.check()
 await dlg.screenshot({path:path.join(dest,'备份文件选择.png')})
 const download=async label=>{let done=page.waitForEvent('download');await button(label,dlg).click();let d=await done;await dlg.waitFor({state:'hidden'});return fs.readFile(await d.path(),'utf8')}
 let plain=JSON.parse((JSON.parse(await download('下载普通备份'))).payload)
 assert.equal(plain.sources.length,1);assert.equal(plain.fileName,name);assert.equal(plain.lastTool,'attendance')
 assert.equal(plain.bytes,plain.sources[0].bytes);assert.equal(plain.modules.cleaning.inputId,'')
 assert(!JSON.stringify(plain).includes('单独清洗标记'))
 assert(plain.versions.every(v=>!v.sourceId||v.sourceId===plain.sources[0].id))
 console.log('PASS 考勤同名双来源、默认单选、空选禁用和实际单文件下载')
 await openBackup();await other.check();await dlg.getByRole('radio',{name:/加密备份/}).check()
 await dlg.getByLabel('设置密码',{exact:true}).fill('test-backup-only');await dlg.getByLabel('确认密码',{exact:true}).fill('test-backup-only')
 const encrypted=await download('下载加密备份');assert.equal(JSON.parse(encrypted).mode,'encrypted')
 async function restore(body,password){
  const restore=button('恢复项目');if(!await restore.isVisible())await menu.click();await restore.click()
  const dialog=page.getByRole('dialog',{name:'恢复项目'});await dialog.locator('input[type=file]').setInputFiles({name:'test.jx',mimeType:'application/json',buffer:Buffer.from(body)})
  if(password){await dialog.getByLabel('备份密码',{exact:true}).fill(password);await button('解锁并继续',dialog).click()}
  await button('恢复此项目',dialog).click();await dialog.waitFor({state:'hidden'})
 }
 await restore(encrypted,'test-backup-only')
 await openBackup();assert(await current.isChecked());assert.equal(await other.isChecked(),false)
 await other.check();plain=JSON.parse(JSON.parse(await download('下载普通备份')).payload)
 assert.equal(plain.sources.length,2);assert.equal(plain.sources.filter(f=>Buffer.from(f.bytes,'base64').toString().includes('单独清洗标记')).length,1)
 console.log('PASS 加密多文件实际恢复与默认选项重置')
 await page.goto(origin+'/#/cleaning');await button('步骤（0）').waitFor();await openBackup()
 assert(await current.isChecked());assert.equal(await dlg.locator('label').filter({hasText:'考勤文件'}).getByRole('checkbox').isChecked(),false)
 const cleanOnly=await download('下载普通备份')
 await restore(cleanOnly)
 await openBackup();assert.equal(await checks.count(),1);assert(await current.isChecked());assert.deepEqual(errors,[])
 console.log('PASS 清洗入口反向核对、单文件真实恢复、未选文件排除，控制台无异常')
 }finally{await page.close()}
}
