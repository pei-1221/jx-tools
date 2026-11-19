/* global localStorage, window, getComputedStyle, requestAnimationFrame */
import { chromium } from 'playwright'
import path from 'node:path'
import fs from 'node:fs/promises'
import { pathToFileURL, fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import * as X from 'xlsx'
const __dirname = fileURLToPath(new URL('.', import.meta.url))
await fs.mkdir(new URL('../../../evidence/', import.meta.url), { recursive: true });
(/* 运行文件任务反馈的浏览器场景，并在结束时释放资源。 */ async () => {
  const browser = await chromium.launch({headless:true, ...(process.env.JX_BROWSER ? {executablePath:process.env.JX_BROWSER} : {})});
  try {
    const context = await browser.newContext({viewport:{width:1440,height:1000}});
    await context.addInitScript(/* 在页面初始化阶段采样取消控件的可用和呈现状态。 */ () => {
      localStorage.setItem('jx:guide:v1:attendance','seen');
      window.taskSamples = [];
      let last = '';
      /** 采集可见取消按钮的尺寸、颜色、可用性及所属状态区。 */
      function sample() {
        const controls = [...document.querySelectorAll('button')].filter(/* 仅采集真实可见的取消文件处理按钮。 */ el => el.textContent === '取消文件处理' && el.getBoundingClientRect().width > 0).map(/* 将按钮实时布局和交互状态写入样本。 */ el => ({
          width:el.getBoundingClientRect().width, background:getComputedStyle(el).backgroundColor,
          enabled:!el.matches(':disabled'), inStatus:!!el.closest('.file-task-status'),
          scope:el.closest('.bulk-panel') ? 'bulk' : el.closest('.project-backup-dialog') ? 'backup' : el.closest('.project-controls') ? 'import' : 'review',
        }));
        const value = JSON.stringify(controls);
        if (value !== last && controls.length) window.taskSamples.push(...controls);
        last = value;
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',/* 收集文件任务反馈过程中的页面异常。 */ e=>errors.push(e.message));
    page.on('dialog',/* 自动确认文件任务验收中的对话框。 */ d=>d.accept());
    /** 按完整按钮名称定位任务反馈操作。 */
    const button = name=>page.getByRole('button',{name,exact:true});
    /** 下载任务结果后读取实际文件字节。 */
    const download = async name => {
      const [file] = await Promise.all([page.waitForEvent('download'),button(name).click()]);
      return fs.readFile(await file.path());
    };
    await page.goto(pathToFileURL(path.resolve(__dirname,'../../../jx-v41-offline.html')).href+'#/attendance');
    await page.waitForFunction(/* 等待文件选择器结束忙碌状态。 */ ()=>!document.querySelector('input[type=file]')?.disabled);
    const book = X.utils.book_new();
    X.utils.book_append_sheet(book,X.utils.aoa_to_sheet([['工号','001','姓名','合成甲','部门','测试'],[7],['09:00 12:00 14:00 18:00']]),'打卡');
    const buffer=X.write(book,{type:'buffer',bookType:'xlsx'});
    await page.getByLabel('选择导入文件',{exact:true}).setInputFiles({name:'合成.xlsx',mimeType:'application/octet-stream',buffer});
    await page.locator('input[type=month]').fill('2026-11');
    await button('下一步：确认规则').click();
    await button('确认规则，开始核对 →').click();
    await button('批量处理').click();
    const template = await download('导出异常与补充模板');
    await page.getByLabel('选择批量补充模板',{exact:true}).setInputFiles({name:'模板.xlsx',mimeType:'application/octet-stream',buffer:template});
    await page.locator('.bulk-review').waitFor();
    await button('项目管理').click();
    await button('备份项目').click();
    const backup = await download('下载普通备份');
    await button('恢复项目').click();
    await page.getByLabel('选择项目备份文件',{exact:true}).setInputFiles({name:'合成.jx',mimeType:'application/json',buffer:backup});
    await button('恢复此项目').waitFor();
    await button('恢复此项目').click();
    await page.locator('.attendance-review-surface').waitFor();
    await page.waitForFunction(/* 等待文件输入重新可用后再继续下一项。 */ ()=>!document.querySelector('input[type=file]')?.disabled);
    // Replacement initiated from the compact review surface must still expose cancellation.
    const next=page.getByLabel('选择导入文件',{exact:true});
    const big=Buffer.from('\ufeff姓名,日期,时间\r\n'+Array.from({length:30000},/* 生成合成重复行以覆盖长时间文件任务。 */ ()=> '合成甲,2026-11-07,09:00').join('\r\n'));
    await next.setInputFiles({name:'取消更换.csv',mimeType:'text/csv',buffer:big});
    await button('取消文件处理').click();
    await page.locator('.project-layout-error').filter({hasText:'操作已取消'}).waitFor();
    assert.match(await page.locator('.review-file-strip').innerText(),/合成.xlsx/);
    const samples=await page.evaluate(/* 从测试页面取回已记录的按钮状态样本。 */ ()=>window.taskSamples);
    for(const scope of ['import','bulk','backup','review']) assert(samples.some(/* 确认当前处理阶段确实采集到至少一个样本。 */ s=>s.scope===scope),'Missing task scope: '+scope);
    assert(samples.every(/* 验证每个样本中的按钮均可用、位于状态区且符合尺寸与颜色约定。 */ s=>s.enabled && s.inStatus && s.width<200 && s.background==='rgb(255, 255, 255)'));
    assert.deepEqual(errors,[]);
    const result={samples,errors,checks:['template export/import','plain backup/restore','review replacement cancellation']};
    await fs.writeFile(path.resolve(__dirname,'../../../evidence/task-feedback.json'),JSON.stringify(result,null,2));
    process.stdout.write(JSON.stringify(result,null,2)+'\n');
  } finally { await browser.close(); }
})().catch(/* 保留验收错误到标准错误流并设置失败退出码。 */ e=>{process.stderr.write(String(e)+'\n');process.exitCode=1;});
