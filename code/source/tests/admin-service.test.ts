import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { Store, newAccount, otp, usage, metrics } from '../server/store.ts'
import { createApp } from '../server/app.ts'
const secret = '1234567890123456789012345678901234567890'
const origin = 'http://127.0.0.1:5173'
void test('simultaneous logins consume one authenticator code only once', /* 并发登录同时使用一个动态码时，只允许一次成功。 */ async () => {
  const f = await fixture()
  try {
    const credentials = { name: 'owner', password: 'test-only-long-password', otp: otp(secret) }
    const results = await Promise.all([f.request('auth/login', credentials), f.request('auth/login', credentials)])
    assert.deepEqual(results.map(/* 提取并发登录状态，核对只有一次成功。 */ r => r.status).sort(), [200, 401])
    assert.equal(f.store.list('session').length, 1)
  } finally { await f.close() }
})
/** 构造可覆盖字段的合成统计事件，用于接口校验。 */
function event(patch:Record<string,unknown>={}) {return {id:randomUUID(),module:'attendance',device:randomUUID(),flow:randomUUID(),operation:randomUUID(),stage:'import',outcome:'start',version:'0.41.0',source:'web',duration:5,code:'',...patch}}
/** 在独立存储中建立各角色账号和测试服务。 */
async function fixture(publicOrigin?: string) {
  const store=new Store(':memory:')
  for (const [name,role,scope] of [['owner','owner',['attendance']],['operator','operator',['attendance']],['viewer','viewer',['attendance']],['isolated','operator',['cleaning']]] as const) {const a=newAccount(name,'test-only-long-password',role,[...scope],secret);store.put('account',a.id,a)}
  const server=createApp(store,{origin,publicOrigin,secure:false}); await new Promise<void>(/* 等临时服务成功监听本机随机端口后才发送请求。 */ r=>server.listen(0,'127.0.0.1',r))
  const address=server.address(); if (!address || typeof address==='string') throw new Error('listen failed')
  const base=`http://127.0.0.1:${address.port}/api/`
  /** 使用可选会话凭据及请求头向测试服务发起请求。 */
  async function request(path:string,body?:unknown,session?:{cookie:string;csrf:string},headers:Record<string,string>={}) {
    const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...(session?{Cookie:session.cookie,'X-CSRF-Token':session.csrf}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)})
    return {status:res.status,body:await res.json() as Record<string,unknown>,cookie:res.headers.get('set-cookie')?.split(';')[0]??''}
  }
  /** 以指定账号完成测试登录，保留会话和防伪凭据。 */
  async function login(name:string) {const r=await request('auth/login',{name,password:'test-only-long-password',otp:otp(secret)});assert.equal(r.status,200);return {cookie:r.cookie,csrf:String(r.body.csrf)}}
  return {store,request,login,/* 断开现有连接，待服务器关闭再释放存储。 */ close:async()=>{server.closeAllConnections();await new Promise<void>(/* 等待服务关闭完成后继续清理测试资源。 */ r=>server.close(/* 关闭回调触发后解除等待。 */ ()=>r()));store.close()}}
}
void test('admin denies anonymous reads, foreign origins, missing CSRF, wrong passwords and OTP',/* 分别检查匿名请求、跨源、缺少请求凭证以及密码和动态码错误。 */ async()=>{
 const f=await fixture();try {
  assert.equal((await f.request('admin/overview')).status,401)
  assert.equal((await f.request('auth/login',{name:'owner',password:'wrong',otp:otp(secret)})).status,401)
  assert.equal((await f.request('auth/login',{name:'owner',password:'test-only-long-password',otp:'bad'})).status,401)
  const owner=await f.login('owner')
  assert.equal((await f.request('admin/modules',{id:'attendance',enabled:false},owner,{Origin:'https://evil.example'})).status,403)
  assert.equal((await f.request('admin/modules',{id:'attendance',enabled:false},owner,{'X-CSRF-Token':'wrong'})).status,403)
  assert.equal((await f.request('auth/login',{name:'owner',password:'test-only-long-password',otp:otp(secret)})).status,401)
  assert.equal((await f.request('auth/logout',{},owner)).status,200)
  assert.equal((await f.request('admin/overview',undefined,owner)).status,401)
 }finally{await f.close()}
})
void test('public site origin is accepted for opted-in events only', /* 用户站可提交统计事件，管理写入仍局限于后台站点。 */ async () => {
  const headers = { Origin: 'https://public.example.test' }
  const f = await fixture(headers.Origin)
  try {
    const eventResult = await f.request('public/events', event(), undefined, headers)
    assert.equal(eventResult.status, 200)
    const owner = await f.login('owner')
    assert.equal((await f.request('admin/modules', { id: 'attendance', enabled: false }, owner, headers)).status, 403)
  } finally { await f.close() }
})
void test('feedback persists idempotently; per-module visibility and write roles are enforced server-side',/* 重复提交反馈只写入一次，读取与修改分别按服务端模块权限检查。 */ async()=>{
 const f=await fixture();try {
  const row={id:randomUUID(),module:'attendance',stage:'import',version:'0.41.0',description:'导入时遇到问题',contact:''}
  assert.equal((await f.request('public/feedback',row)).status,200)
  assert.equal((await f.request('public/feedback',row)).status,200)
  assert.equal(f.store.list('feedback').length,1)
  const viewer=await f.login('viewer'),operator=await f.login('operator'),isolated=await f.login('isolated')
  assert.equal((await f.request('admin/feedback',undefined,viewer)).status,200)
  assert.deepEqual((await f.request('admin/feedback',undefined,isolated)).body,[])
  assert.equal((await f.request('admin/feedback?module=attendance',undefined,isolated)).status,403)
  assert.equal((await f.request('admin/feedback',{id:row.id,status:'处理中'},viewer)).status,403)
  assert.equal((await f.request('admin/feedback',{id:row.id,status:'处理中'},isolated)).status,404)
  assert.equal((await f.request('admin/feedback',{id:row.id,status:'处理中',note:'已复现'},operator)).status,200)
  assert.equal((await f.request('admin/accounts',undefined,operator)).status,403)
  assert.equal((await f.request('admin/modules',{id:'attendance',enabled:false},operator)).status,403)
  assert.equal(f.store.get<{status:string}>('feedback',row.id)?.status,'处理中')
  assert.ok(f.store.list('audit').length>=4)
 }finally{await f.close()}
})
void test('events reject file content, arbitrary error messages, bad module and nonfinite durations',/* 统计事件须拒绝文件内容、任意错误正文、非法模块和无穷时长。 */ ()=>{
 for (const patch of [{filename:'private.xlsx'},{rows:[['员工']]},{code:'张三导入失败'},{module:'unknown'},{duration:Infinity},{device:'employee-name'}]) assert.throws(/* 使用当前非法字段组合验证统计事件会被拒绝。 */ ()=>usage(event(patch)))
 assert.equal(usage(event()).module,'attendance')
})
void test('stale feedback editor cannot overwrite a newer note or append a success audit', /* 旧版反馈编辑发生冲突时，保留新备注且不写成功审计。 */ async () => {
  const f = await fixture()
  try {
    const id = randomUUID()
    await f.request('public/feedback', { id, module: 'attendance', stage: 'import', version: '0.41.0', description: '合成反馈', contact: '' })
    const session = await f.login('operator')
    assert.equal((await f.request('admin/feedback', { id, status: '处理中', note: '先保存的内容', expectedRevision: 0 }, session)).status, 200)
    const auditCount = f.store.list('audit').length
    assert.equal((await f.request('admin/feedback', { id, status: '已完成', note: '旧页面覆盖', expectedRevision: 0 }, session)).status, 409)
    assert.equal(f.store.get<{note:string}>('feedback', id)?.note, '先保存的内容')
    assert.equal(f.store.list('audit').length, auditCount)
    assert.equal((await f.request('admin/feedback', { id, status: '已完成', note: '刷新后保存', expectedRevision: 1 }, session)).status, 200)
  } finally { await f.close() }
})
void test('event retry and terminal conflicts do not inflate counts; paused collection preserves tools API',/* 统计重试和冲突结束状态不能增加计数，暂停采集后工具仍可使用。 */ async()=>{
 const f=await fixture();try {
  const start=event();await f.request('public/events',start);await f.request('public/events',start)
  await f.request('public/events',{...start,id:randomUUID(),outcome:'success'})
  await f.request('public/events',{...start,id:randomUUID(),outcome:'failure',code:'IMPORT_FAILED'})
  assert.equal(f.store.list('event').length,2)
  const owner=await f.login('owner')
  assert.equal((await f.request('admin/overview',undefined,owner)).body.success,1)
  await f.request('admin/modules',{id:'attendance',enabled:false},owner)
  assert.equal((await f.request('public/events',event())).body.accepted,false)
  assert.equal((await f.request('health')).status,200)
  assert.equal(f.store.list('event').length,2)
 }finally{await f.close()}
})
void test('metrics deduplicate devices and cohort flows; cancellation is separate from successful attempts',/* 按设备去重并核算分组流程，单独记录取消与成功。 */ ()=>{
 const first=usage(event()), duplicate=usage(event({device:first.device,flow:first.flow,outcome:'success'})), exported=usage(event({device:first.device,flow:first.flow,stage:'export',outcome:'success'}))
 const cancelled=usage(event({outcome:'cancel'}))
 const m=metrics([first,duplicate,exported,cancelled])
 assert.equal(m.devices,2);assert.equal(m.flowStarts,1);assert.equal(m.flowCompleted,1);assert.equal(m.exports,1);assert.equal(m.success,2);assert.equal(m.cancelled,1);assert.equal(m.failures,0)
 const noStart=metrics([exported]);assert.equal(noStart.flowCompleted,0)
})
void test('permissions changes revoke sessions, protect owner and do not expose secrets',/* 变更权限应撤销会话，保护所有者并避免返回秘密字段。 */ async()=>{
 const f=await fixture();try {
  const owner=await f.login('owner'),viewer=await f.login('viewer')
  const accounts=await f.request('admin/accounts',undefined,owner)
  assert.ok(!JSON.stringify(accounts.body).includes('hash'));assert.ok(!JSON.stringify(accounts.body).includes(secret))
  const user=f.store.list<{id:string;name:string}>('account').find(/* 分别按测试角色名定位权限操作的目标账号。 */ a=>a.name==='viewer')!
  assert.equal((await f.request('admin/accounts',{id:user.id,role:'viewer',modules:['attendance'],disabled:true,verify:otp(secret)},owner)).status,200)
  assert.equal((await f.request('admin/overview',undefined,viewer)).status,401)
  const created=await f.request('admin/accounts',{name:'new-viewer',password:'test-only-long-password',role:'viewer',modules:['attendance'],disabled:true,totp:secret,verify:otp(secret)},owner)
  assert.equal(created.status,400)
  assert.equal(created.body.error,'请通过邮件邀请创建账号')
  assert.equal(f.store.list<{name:string}>('account').some(/* 确认被拒绝的创建请求没有留下账号。 */ a=>a.name==='new-viewer'),false)
  const scoped=await f.request('admin/modules?module=attendance',undefined,owner)
  assert.equal((scoped.body as unknown as unknown[]).length,1)
  const main=f.store.list<{id:string;name:string}>('account').find(/* 分别按测试角色名定位权限操作的目标账号。 */ a=>a.name==='owner')!
  assert.equal((await f.request('admin/accounts',{id:main.id,role:'viewer',modules:[],disabled:true,verify:otp(secret)},owner)).status,400)
 }finally{await f.close()}
})
void test('backup and restore retain persisted feedback; failed transaction leaves no partial audit',/* 恢复备份后可读原反馈，失败事务不应残留审计记录。 */ ()=>{
 const dir=mkdtempSync(join(tmpdir(),'jx-admin-test-'));try {
  const db=join(dir,'original.sqlite'),backup=join(dir,'backup.sqlite'),restored=join(dir,'restored.sqlite')
  const store=new Store(db);store.put('feedback','one',{description:'test'})
  assert.throws(/* 触发一次有业务写入的失败事务，检查回滚效果。 */ ()=>store.transaction(/* 写入合成反馈后模拟磁盘故障。 */ ()=>{store.put('feedback','bad',{});throw new Error('disk simulation')}));assert.equal(store.get('feedback','bad'),undefined)
  execFileSync(process.execPath,['server/backup.ts','backup',db,backup]);store.close()
  execFileSync(process.execPath,['server/backup.ts','restore',backup,restored])
  const reopened=new Store(restored);assert.deepEqual(reopened.get('feedback','one'),{description:'test'});reopened.close()
  assert.throws(/* 再次向已有数据库路径恢复备份，须拒绝覆盖。 */ ()=>execFileSync(process.execPath,['server/backup.ts','restore',backup,restored],{stdio:'pipe'}))
 }finally{rmSync(dir,{recursive:true,force:true})}
})

void test('all-module summaries, records and privileged endpoints respect every role and empty scopes', /* 按角色和空授权范围复查汇总、明细及管理入口。 */ async () => {
 const f = await fixture(); try {
  const empty = newAccount('empty-viewer','test-only-long-password','viewer',[],secret)
  f.store.put('account',empty.id,empty)
  const ids = new Map<string,string>()
  for (const module of ['attendance','cleaning','statistics','chart']) {
   const row = usage(event({module,outcome:'failure',code:'IMPORT_FAILED',version:module==='attendance'?'1.0':'9.9'}))
   f.store.put('event',row.id,row); ids.set(module,row.id)
   f.store.put('feedback',row.id,{id:row.id,module,at:row.at,status:'待处理',description:module+' private',contact:module+'@example.test'})
  }
  for (const [name,scope] of [['owner',['attendance','cleaning','statistics','chart']],['operator',['attendance']],['viewer',['attendance']],['isolated',['cleaning']],['empty-viewer',[]]] as const) {
   const session = await f.login(name)
   const summary = await f.request('admin/overview?module=all',undefined,session)
   assert.equal(summary.status,200)
   assert.equal(summary.body.devices,scope.length)
   assert.equal(summary.body.failures,scope.length)
   assert.deepEqual((summary.body.modules as {id:string}[]).map(/* 提取响应中各模块标识以对照授权范围。 */ m=>m.id),scope)
   if (name==='viewer' || name==='operator') assert.deepEqual(summary.body.versions,['1.0'])
   if (!scope.length) {assert.deepEqual(summary.body.suggestions,[]);assert.deepEqual(summary.body.versions,[])}
   for (const route of ['feedback','errors']) {
    const rows = await f.request('admin/'+route,undefined,session)
    assert.equal((rows.body as unknown as {module:string}[]).length,scope.length)
    for (const row of rows.body as unknown as {module:string}[]) assert.ok((scope as readonly string[]).includes(row.module))
    for (const module of ['attendance','cleaning','statistics','chart']) {
     const allowed = (scope as readonly string[]).includes(module)
     assert.equal((await f.request('admin/'+route+'?module='+module,undefined,session)).status,allowed?200:403)
     const current = f.store.get<{revision?:number}>(route==='feedback'?'feedback':'error-state',ids.get(module)!)
     const result = await f.request('admin/'+route,{id:ids.get(module),status:'处理中',expectedRevision:current?.revision??0},session)
     assert.equal(result.status,name.includes('viewer')?403:allowed?200:404)
    }
   }
   for (const route of ['accounts','audit','modules']) assert.equal((await f.request('admin/'+route,undefined,session)).status,name==='owner'?200:403)
   for (const [route,body] of [['modules',{id:'attendance',enabled:true}],['accounts',{role:'owner',modules:['attendance'],verify:otp(secret)}],['improvements',{id:'IMPORT_FAILED',status:'处理中'}]] as const) {
    if(name!=='owner') assert.equal((await f.request('admin/'+route,body,session)).status,403)
   }
   assert.equal((await f.request('admin/overview?module=unknown',undefined,session)).status,403)
  }
 } finally {await f.close()}
})

void test('removing module grants revokes existing sessions and cannot restore access through old cookies', /* 撤销模块授权后，旧会话和旧 Cookie 均不能恢复访问。 */ async () => {
 const f=await fixture(); try {
  const owner=await f.login('owner'), operator=await f.login('operator')
  const account=f.store.list<{id:string;name:string}>('account').find(/* 按账号名定位将被撤销模块权限的运营人员。 */ a=>a.name==='operator')!
  assert.equal((await f.request('admin/accounts',{id:account.id,role:'viewer',modules:[],disabled:false,verify:otp(secret)},owner)).status,200)
  for(const route of ['overview','feedback','errors','accounts','audit','modules']) assert.equal((await f.request('admin/'+route,undefined,operator)).status,401)
  assert.equal((await f.request('admin/feedback',{id:'old-record',status:'已完成'},operator)).status,401)
 } finally {await f.close()}
})
