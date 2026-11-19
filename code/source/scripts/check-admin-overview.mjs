import assert from 'node:assert/strict'
import console from 'node:console'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
try {
 const { OverviewPanel } = await server.ssrLoadModule('/src/admin/OverviewPanel.tsx')
 const stats = {devices:3,newDevices:2,returningDevices:1,operations:6,success:4,failures:1,cancelled:1,exports:2,flowStarts:3,flowCompleted:2,insufficient:true,versions:['0.41.0'],suggestions:[],stages:[{stage:'import',count:3}]}
 const modules = [{id:'attendance',integrated:true,enabled:true,...stats},{id:'cleaning',integrated:false,enabled:false,...stats}]
 /** 按模块权限和数据集渲染后台概览供静态断言。 */
 const render = (module, rows=modules) => renderToStaticMarkup(createElement(OverviewPanel,{overview:{...stats,modules:rows},module,owner:false,busy:false,/* 静态渲染不执行状态变更，提供空状态回调。 */ onStatus:()=>{}}))
 const all = render('all')
 assert.match(all,/各模块主要指标/); assert.match(all,/80.0%/); assert.doesNotMatch(all,/导入考勤|完整考勤周期|优先改善/)
 assert.match(all,/数据清洗<\/td><td>未接入<\/td><td>—<\/td>/)
 const attendance = render('attendance',[modules[0]])
 assert.match(attendance,/考勤使用流程/);assert.match(attendance,/导入考勤/)
 const unavailable=render('cleaning',[modules[1]])
 assert.match(unavailable,/尚未接入统计/);assert.doesNotMatch(unavailable,/考勤|<strong>3<\/strong>/)
 const empty=render('all',[])
 assert.match(empty,/暂无授权模块/);assert.doesNotMatch(empty,/考勤|数据清洗/)
 const { AccountForm } = await server.ssrLoadModule('/src/admin/AccountForm.tsx')
 const form = renderToStaticMarkup(createElement(AccountForm,{account:{id:'',name:'',role:'viewer',modules:[],disabled:false},busy:false,/* 静态渲染无需处理真实取消动作。 */ onCancel:()=>{},/* 只验证概览输出，此处不写入保存结果。 */ onSave:()=>{}}))
 assert.match(form,/jx-account-grid/);assert.match(form,/接收邮箱/);assert.doesNotMatch(form,/初始密码|账号状态/)
 console.log('Overview render checks passed: all modules, attendance, unintegrated and empty permission scopes.')
} finally { await server.close() }
