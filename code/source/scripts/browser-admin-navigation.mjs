// Run after npm run build. Optional JX_BROWSER_PATH selects installed Edge/Chrome.
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { chromium } from 'playwright'
const dist = path.resolve('dist-admin')
const server = http.createServer(/* 用临时 HTTP 服务向浏览器提供实际构建目录中的页面。 */ (req,res)=>{
  void (/* 解析静态资源路径，仅返回构建目录内允许的文件。 */ async()=>{
    const pathname = new URL(req.url,'http://localhost').pathname
    const target = path.resolve(dist,'.'+(pathname==='/'?'/index.html':pathname))
    if (!target.startsWith(dist+path.sep)) {res.writeHead(404);res.end();return}
    try {const data=await fs.readFile(target);res.setHeader('Content-Type',target.endsWith('.js')?'text/javascript':target.endsWith('.css')?'text/css':'text/html');res.end(data)}
    catch {res.writeHead(404);res.end()}
  })().catch(/* 静态文件读取失败时立即中止浏览器响应。 */ ()=>res.destroy())
})
await new Promise(/* 等待测试服务器在本机随机端口完成监听。 */ resolve=>server.listen(0,'127.0.0.1',resolve))
let browser
try {
  browser=await chromium.launch({headless:true,timeout:10000,...(process.env.JX_BROWSER_PATH?{executablePath:process.env.JX_BROWSER_PATH}:{}),args:['--no-sandbox']})
  const page=await browser.newPage({viewport:{width:1885,height:947}})
  const failures=[];page.on('pageerror',/* 收集页面运行时异常，供导航验收结束时统一断言。 */ error=>failures.push(error.message))
  const owner={id:'owner',name:'test-owner',role:'owner',modules:['attendance'],disabled:false}
  const audit=[{id:'log-1',at:'2026-11-16T01:00:00Z',actor:'test-owner',action:'登录',target:'owner'}]
  const overview={devices:0,newDevices:0,returningDevices:0,operations:0,success:0,failures:0,cancelled:0,exports:0,flowStarts:0,flowCompleted:0,insufficient:true,versions:[],suggestions:[],stages:[],modules:[]}
  let releaseErrors
  await page.route('**/api/**',/* 拦截管理接口并暂缓错误列表响应，模拟异步导航竞态。 */ async route=>{
    const endpoint=new URL(route.request().url()).pathname
    if(endpoint==='/api/admin/errors') await new Promise(/* 保留释放延迟响应的句柄，让测试可决定返回顺序。 */ resolve=>{releaseErrors=resolve})
    const data=endpoint==='/api/auth/me'?{account:owner,csrf:'test-only'}:endpoint==='/api/admin/audit'?audit:endpoint==='/api/admin/accounts'?[owner]:endpoint==='/api/admin/overview'?overview:[]
    await route.fulfill({json:data})
  })
  await page.goto(`http://127.0.0.1:${server.address().port}/#/admin`)
  await page.getByRole('heading',{name:'数据概览',exact:true}).waitFor()
  for(let i=0;i<3;i++) {
    await page.getByRole('button',{name:'操作日志',exact:true}).click()
    await page.getByRole('cell',{name:'登录',exact:true}).waitFor()
    await page.getByRole('button',{name:'账号与权限',exact:true}).click()
    await page.getByRole('cell',{name:'test-owner',exact:true}).waitFor()
    assert.equal(await page.getByRole('cell',{name:'全部模块',exact:true}).count(),1)
  }
  // A late response from a different page must never replace the current account rows.
  const pending = page.waitForRequest('**/api/admin/errors*')
  await page.getByRole('button',{name:'错误记录',exact:true}).click()
  await pending
  await page.getByRole('button',{name:'账号与权限',exact:true}).click()
  await page.getByRole('cell',{name:'test-owner',exact:true}).waitFor()
  const delayed = page.waitForResponse('**/api/admin/errors*')
  releaseErrors?.()
  await delayed
  await page.getByRole('cell',{name:'test-owner',exact:true}).waitFor()
  await page.getByRole('button',{name:'统计设置',exact:true}).hover()
  const background=await page.getByRole('button',{name:'统计设置',exact:true}).evaluate(/* 读出当前按钮背景色，用于核对导航选择状态。 */ el=>el.ownerDocument.defaultView.getComputedStyle(el).backgroundColor)
  assert.equal(background,'rgb(240, 244, 250)')
  assert.deepEqual(failures,[])
  process.stdout.write('PASS: audit → accounts repeated navigation, delayed response isolation, light sidebar hover, no page errors.\n')
} finally {
  if(browser) await browser.close()
  server.closeAllConnections();await new Promise(/* 等待测试服务器彻底关闭，避免回环端口泄漏。 */ resolve=>server.close(resolve))
}
