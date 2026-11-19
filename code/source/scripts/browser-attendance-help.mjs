import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { helpArticles, helpChapters } from '../src/attendance/help-content.ts'
/** 按三个颜色通道计算相对亮度，供帮助按钮对比度核算。 */
function contrast([r,g,b]) {
  const linear=[r,g,b].map(/* 将各颜色通道由显示值转换到线性亮度。 */ value=>{const n=value/255;return n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4})
  return .2126*linear[0]+.7152*linear[1]+.0722*linear[2]
}
const run = process.env.JX_HELP_RUN ?? 'web'
if (!/^[a-z0-9-]+$/.test(run)) throw new Error('Invalid evidence run name')
const root = new URL(`../../../evidence-attendance-help/${run}/`, import.meta.url)
await mkdir(root,{recursive:true})
const browser = await chromium.launch({executablePath:process.env.JX_BROWSER,headless:true})
const context = await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1,offline:run==='offline'})
const page = await context.newPage()
const checks=[], errors=[]
const requests=[]
page.on('request', /* 记录 HTTP 请求，用于确认离线帮助未访问外部网络。 */ request => { if (/^https?:/.test(request.url())) requests.push(request.url()) })
page.on('pageerror',/* 收集帮助页面的运行错误。 */ e=>errors.push(e.message))
/** 断言通过后将该场景加入已验证列表。 */
const check = (name, condition) => {assert.ok(condition,name);checks.push(name)}
/** 按验收场景名保存当前帮助界面的截图。 */
const screenshot = name => page.screenshot({path:fileURLToPath(new URL(name+'.png',root))})
try {
  await page.goto(process.env.JX_HELP_URL ?? 'http://127.0.0.1:5177/#/attendance')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button',{name:'跳过指引',exact:true}).click()
  await page.getByRole('button',{name:'使用帮助',exact:true}).click()
  const dialog=page.locator('dialog.attendance-help')
  await dialog.waitFor({state:'visible'})
  const box=await dialog.boundingBox()
  check('桌面水平垂直居中',Math.abs(box.x+box.width/2-720)<2&&Math.abs(box.y+box.height/2-500)<2)
  check('右上角叉号存在',await page.getByLabel('关闭使用帮助',{exact:true}).locator('svg').count()===1)
  const menuButton=page.locator('.attendance-help nav button').nth(1)
  await menuButton.hover()
  const colors=await menuButton.evaluate(/* 读取按钮计算后的前景及背景色。 */ el=>{const style=document.defaultView.getComputedStyle(el);return [style.color,style.backgroundColor].map(/* 从 CSS 颜色字符串提取三个数值通道。 */ value=>value.match(/[\d.]+/g).slice(0,3).map(Number))})
  const luminances=colors.map(contrast).sort(/* 将两个亮度值从高到低排列，以计算对比度。 */ (a,b)=>b-a)
  check('目录悬停文字对比度至少4.5', (luminances[0]+.05)/(luminances[1]+.05)>=4.5)
  await screenshot('help-desktop')
  await page.getByRole('searchbox').fill('休息日')
  check('搜索有结果',(await page.locator('.attendance-help-search-results button').count())>0)
  await page.locator('.attendance-help-search-results button').first().click()
  await page.getByRole('searchbox').fill('不存在的问题xyz')
  check('无结果仍保留目录',await page.getByRole('navigation',{name:'考勤帮助目录'}).isVisible())
  await page.getByRole('searchbox').fill('')
  await page.locator('.attendance-help-related button').first().click()
  const title=await page.locator('#attendance-article-title').innerText()
  await page.locator('.attendance-help footer button').last().click()
  check('下一节切换',await page.locator('#attendance-article-title').innerText()!==title)
  await page.locator('.attendance-help footer button').first().click()
  check('上一节返回',await page.locator('#attendance-article-title').innerText()===title)
  await page.getByLabel('关闭使用帮助',{exact:true}).click()
  check('叉号关闭帮助',!await dialog.isVisible())
  check('关闭后焦点返回帮助入口',await page.getByRole('button',{name:'使用帮助',exact:true}).evaluate(/* 比较活动元素以确认关闭弹窗后焦点回到入口。 */ el=>el===document.activeElement))
  await page.reload();await page.waitForLoadState('networkidle')
  check('跳过记录保留',await page.getByRole('button',{name:'跳过指引',exact:true}).count()===0)
  await page.getByRole('button',{name:'使用帮助',exact:true}).click()
  await page.getByRole('button',{name:'新手指引',exact:true}).click()
  await page.getByRole('button',{name:'跳过指引',exact:true}).waitFor()
  check('帮助重开新手指引',true)
  await page.getByRole('button',{name:'跳过指引',exact:true}).click()
  await page.getByRole('button',{name:'使用帮助',exact:true}).click()
  await page.getByRole('button',{name:'放大截图：选择文件',exact:true}).click()
  await page.getByRole('region',{name:'截图放大'}).waitFor()
  check('图片真实加载',await page.locator('.attendance-help-zoom img').evaluate(/* 确认帮助图片加载完成且具有非零原始宽度。 */ img=>img.complete&&img.naturalWidth>0))
  await page.keyboard.press('Escape')
  check('Esc仅关闭放大',await dialog.isVisible()&&await page.getByRole('region',{name:'截图放大'}).count()===0)
  let imageCount=0
  const scenes=new Set()
  for (const article of helpArticles) {
    const chapter=page.getByRole('navigation',{name:'考勤帮助目录'}).locator('details').nth(article.chapter)
    if (!await chapter.evaluate(/* 读取章节元素的展开状态。 */ el=>el.open)) await chapter.locator('summary').click()
    await chapter.getByRole('button',{name:article.title,exact:true}).click()
    assert.equal(await page.locator('#attendance-article-title').innerText(),article.title)
    const images=page.locator('.attendance-help-steps img')
    assert.equal(await images.count(),article.steps.length)
    for (let i=0;i<article.steps.length;i++) {
      await images.nth(i).evaluate(/* 将待检查配图滚动到可见区域中央。 */ el=>el.scrollIntoView({block:'center',behavior:'instant'}))
      await images.nth(i).evaluate(/* 等待浏览器完成图片解码后再校验尺寸。 */ el=>el.decode())
      assert.ok(await images.nth(i).evaluate(/* 检查配图是内嵌 PNG，且原始宽度与截图规范一致。 */ el=>el.naturalWidth===1440&&el.src.startsWith('data:image/png')))
      imageCount++;scenes.add(article.steps[i].shot)
    }
  }
  check(`${helpChapters.length}阶段/${helpArticles.length}问题/${imageCount}步骤/${scenes.size}场景全部内联图片解码成功`,true)
  // Return to the same entry article for consistent desktop/narrow evidence.
  const firstChapter=page.locator('.attendance-help nav details').first()
  await firstChapter.locator('summary').click()
  await firstChapter.getByRole('button',{name:helpArticles[0].title,exact:true}).click()
  await page.setViewportSize({width:390,height:844})
  const narrow=await dialog.boundingBox()
  check('窄屏窗口不溢出',narrow.x>=0&&narrow.y>=0&&narrow.x+narrow.width<=391&&narrow.y+narrow.height<=845)
  check('窄屏无水平内容溢出',await dialog.evaluate(/* 比较滚动宽度和可视宽度，允许一个像素的取整误差。 */ el=>el.scrollWidth<=el.clientWidth+1))
  await screenshot('help-narrow')
  await page.getByRole('searchbox').fill('休息日')
  await page.locator('.attendance-help-search-results button').first().click()
  check('窄屏搜索结果可操作',await page.locator('#attendance-article-title').innerText()!==helpArticles[0].title)
  await page.getByRole('searchbox').fill('')
  await page.keyboard.press('Escape')
  check('Esc关闭帮助',!await dialog.isVisible())
  check('没有请求外部网站',requests.every(/* 限定验收期间记录的请求只能访问本机。 */ url=>/^http:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(url)))
  if (run === 'offline') check('file协议运行且无HTTP网络请求',page.url().startsWith('file:')&&requests.length===0)
  check('无页面错误',errors.length===0)
} catch(error) {
  errors.push(error.message);await screenshot('help-failure').catch(/* 保存失败现场截图出错时，保留最初的验收异常。 */ ()=>{});process.exitCode=1
} finally {
  await writeFile(new URL('interaction-results.json',root),JSON.stringify({testedAt:new Date().toISOString(),browser:browser.version(),url:process.env.JX_HELP_URL,checks,httpRequestCount:requests.length,errors},null,2))
  await browser.close()
}
