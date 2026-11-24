import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { handle } from '../src/usage-stats/handler.ts'
import { collect, report, type Mark, type UsageDB } from '../src/usage-stats/service.ts'

/** 用内存实现相同主键与分页协议，模拟并行重试与跨日。 */
function createDB() {
  const rows = new Map<string,Mark>()
  const db: UsageDB = {
    /** 写入模拟的匿名设备事件。 */
    async save(id,device,stage) { rows.set(id,{_id:id,device,stage}) },
    /** 按游标读取一页测试数据。 */
    async page(after,until) { return [...rows.keys()].filter(/* 选取游标范围内的记录。 */ k => k > after && k < until).sort().slice(0,100).map(/* 按键还原用于统计的事件。 */ k => rows.get(k)!) },
  }
  return { db, rows }
}
/** 生成与首发网页相同的匿名事件。 */
function event(device=randomUUID()) {
  return { id: randomUUID(), device, module:'attendance', flow: randomUUID(), operation:randomUUID(), stage:'import', outcome:'success', version:'0.41.0', source:'web',duration:25,code:'' }
}
void test('授权报表对北京时间跨日、多次导入、重试及超过一页的设备分别去重', /* 验证授权报表对北京时间跨日、多次导入、重试及超过一页的设备分别去重。 */ async () => {
  const {db,rows}=createDB(), now=Date.parse('2026-11-20T00:01:00+08:00'), ago=now-120000
  const a=event()
  await Promise.all([collect(db,a,now),collect(db,a,now),collect(db,a,ago),collect(db,{...a,stage:'export'},now)])
  for(let i=0;i<110;i++) await collect(db,{...event(),stage:'visit'},now)
  await collect(db,{...event(),stage:'visit'},now-8*86400000)
  const weekly=await report(db,7,now)
  assert.deepEqual(weekly.totals,{visit:110,import:1,export:1})
  assert.equal(weekly.days.length,7)
  assert.equal(weekly.days[0].import,1);assert.equal(weekly.days[1].import,1)
  const today=await report(db,1,ago)
  assert.deepEqual(today.totals,{visit:0,import:1,export:0})
  assert.equal(JSON.stringify([...rows.values()]).includes(a.device),false)
})
void test('网关不提供报表，拒绝额外字段，暂停、取消、失败与其他模块不计入', /* 验证网关不提供报表，拒绝额外字段，暂停、取消、失败与其他模块不计入。 */ async () => {
  const {db,rows}=createDB(), admins=new Set(['owner']), origin='https://jianxutools.cn'
  const opts={httpMethod:'POST',headers:{Origin:origin,'Content-Type':'application/json'}}
  const request=/* 生成指定来源和开关状态的模拟请求。 */ (data:object,enabled=true)=>handle({...opts,body:JSON.stringify(data)},db,/* 模拟没有管理权限的调用者。 */ ()=>({}),admins,origin,enabled)
  const good=event()
  for(const patch of [{outcome:'failure'},{outcome:'cancel'},{outcome:'start'},{module:'cleaning'},{stage:'review'}]) await request({...good,...patch})
  await request(good,false)
  assert.equal(rows.size,0)
  const rejected=await request({...good,employee:'敏感字段'})
  assert.equal('statusCode' in rejected && rejected.statusCode,400)
  const privateData=await request({action:'report',days:7,uid:'owner'})
  assert.equal('statusCode' in privateData && privateData.statusCode,400)
  const badOrigin=await handle({...opts,headers:{Origin:'https://example.invalid'},body:JSON.stringify(good)},db,/* 模拟不带身份的统计请求。 */ ()=>({}),admins,origin,true)
  assert.equal('statusCode' in badOrigin&&badOrigin.statusCode,403)
  await request(good);assert.equal(rows.size,1)
  for(const actor of [{},{uid:'other'},{uid:'owner',isAnonymous:true}]) {
    const result=await handle({action:'report',days:1,uid:'owner'},db,/* 为当前用例注入指定用户身份。 */ ()=>actor,admins,origin,true)
    assert.equal('ok' in result && result.ok,false)
  }
  const result=await handle({action:'report',days:1},db,/* 模拟通过认证的后台管理员。 */ ()=>({uid:'owner',isAnonymous:false}),admins,origin,true)
  assert.ok('data' in result && result.data?.totals.import===1)
})
void test('首发客户端默认无上报，授权后发送成功事件，撤回后停止使用设备标识', /* 验证首发客户端默认无上报，授权后发送成功事件，撤回后停止使用设备标识。 */ async (t) => {
  const values = new Map<string,string>(), sent: Record<string,unknown>[] = []
  const {initializeOperations, setUsageConsent, recordStage} = await import('../src/operations/client.ts')
  const saved = new Map<string,PropertyDescriptor|undefined>()
  /** 为 Node 测试隔离浏览器配置和上报网络。 */
  function install(key: string, value: unknown) {
    saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key))
    Object.defineProperty(globalThis,key,{value,configurable:true})
  }
  t.after(/* 在用例结束后恢复全局浏览器对象。 */ () => {
    for (const [key,descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor)
      else Reflect.deleteProperty(globalThis,key)
    }
  })
  install('location',{protocol:'https:',hash:'#/attendance'})
  install('localStorage',{getItem:/* 读取测试浏览器的本地设置。 */ (k:string)=>values.get(k)??null,setItem:/* 写入测试浏览器的授权状态。 */ (k:string,v:string)=>values.set(k,v),removeItem:/* 清除测试浏览器中的指定设置。 */ (k:string)=>values.delete(k)})
  install('fetch',/* 捕获用量请求并提供测试响应。 */ async(path:string,opts:RequestInit)=>{
    if(path==='/api/public/events') sent.push(JSON.parse(String(opts.body)))
    return Response.json(path==='/api/public/config'?{online:true}:{accepted:true})
  })
  await initializeOperations();recordStage('visit');assert.equal(sent.length,0)
  setUsageConsent(true); await new Promise(/* 等待异步统计请求发送完毕。 */ resolve=>setTimeout(resolve,0));recordStage('import')
  assert.ok(sent.some(/* 检查是否上报了成功导入的事件。 */ e=>e.stage==='import'&&e.outcome==='success'))
  const before=sent.length
  setUsageConsent(false);recordStage('export');assert.equal(sent.length,before);assert.equal(values.has('jx-usage-device'),false)
})
