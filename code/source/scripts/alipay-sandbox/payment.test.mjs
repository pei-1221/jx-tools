import assert from 'node:assert/strict'
import {test} from 'node:test'
import {generateKeyPairSync, sign, verify} from 'node:crypto'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {Store} from '../../server/store.ts'
import {recordStore} from '../../server/record-store.ts'
import {EmailAccounts} from '../../server/user-account/service.ts'
import {memberAction} from '../../server/user-account/membership.ts'
import {checkout, notificationHandler} from './payment.mjs'

test('模块月卡：离开页面后自动开通，重试、账号隔离和失败订单', async t => {
  const payerKeys = generateKeyPairSync('rsa',{modulusLength:2048})
  const appKeys = generateKeyPairSync('rsa',{modulusLength:2048})
  const config = {appId:'test-app',sellerId:'test-seller', notifyUrl:'https://sandbox.example.test/sandbox/alipay/notify',
    alipayPublicKey:payerKeys.publicKey, privateKey:appKeys.privateKey}
  const dir = await mkdtemp(path.join(tmpdir(),'jx-pay-test-'))
  const dbPath = path.join(dir,'sandbox.sqlite')
  let db = new Store(dbPath), store = recordStore(db), code
  let time = Date.UTC(2026,11,2,6)
  const accounts = () => new EmailAccounts(store,'1'.repeat(64),'sandbox-v1',async (_email,c) => {code=c},()=>time)
  async function login(mail) {
    const a=accounts(), {challenge}=await a.send(mail,'sandbox-v1','local')
    return (await a.verify(mail,challenge,code,'sandbox-v1','',true)).token
  }
  const inspect = token => accounts().withMember(token,(s,owner,now)=>memberAction(s,owner,now,'membership'))
  const server=createServer((req,res)=>notificationHandler(store,config,()=>time)(req,res))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.db.close();await rm(dir,{recursive:true,force:true})})
  const notifyUrl='http://127.0.0.1:'+server.address().port+'/sandbox/alipay/notify'
  const a=await login('alice@example.test'), b=await login('bob@example.test')
  const before=await inspect(a), otherBefore=await inspect(b)
  const ticket=await checkout(accounts(),a,'cleaning-month',config)
  const params=new URL(ticket.url).searchParams, sig=params.get('sign')
  params.delete('sign')
  params.sort()
  const signed=[...params].map(([k,v])=>k+'='+v).join('&')
  assert(verify('RSA-SHA256',Buffer.from(signed),appKeys.publicKey,Buffer.from(sig,'base64')))
  const item=JSON.parse(params.get('biz_content'))
  assert.equal(item.total_amount,'19.90')
  assert.equal(item.out_trade_no,ticket.order)
  await assert.rejects(checkout(accounts(),'','cleaning-month',config))
  async function send(status, overrides={}, key=payerKeys.privateKey) {
    const fields={app_id:config.appId,seller_id:config.sellerId,out_trade_no:ticket.order,trade_no:'20261202001',
      total_amount:'19.90',trade_status:status,...overrides}
    const canonical=Object.keys(fields).sort().map(k=>k+'='+fields[k]).join('&')
    const signature=sign('RSA-SHA256',Buffer.from(canonical),key).toString('base64')
    const result=await fetch(notifyUrl,{method:'POST',body:new URLSearchParams({...fields,sign:signature,sign_type:'RSA2'})})
    return [result.status,await result.text()]
  }
  await t.test('待付、取消、验签失败及核单不符均保留权益和试用',async()=>{
    const unpaid=await checkout(accounts(),a,'cleaning-month',config)
    for(const status of ['WAIT_BUYER_PAY','TRADE_CLOSED']) assert.deepEqual(await send(status,{out_trade_no:unpaid.order}),[200,'success'])
    for(const fields of [{total_amount:'0.01'},{seller_id:'unexpected'},{app_id:'unexpected'},{out_trade_no:'unknown'}])
      assert.deepEqual(await send('TRADE_SUCCESS',fields),[400,'failure'])
    assert.deepEqual(await send('TRADE_SUCCESS',{},appKeys.privateKey),[400,'failure'])
    assert.deepEqual(await inspect(a),before)
  })
  const paidAt=time
  await t.test('A 离开后服务端独立开通，对并发回调只发一次，B 权益不变',async()=>{
    await Promise.all(Array.from({length:5},async()=>assert.deepEqual(await send('TRADE_SUCCESS'),[200,'success'])))
    const active=await inspect(a)
    assert.equal(active.moduleUntil.cleaning,paidAt+30*86400000)
    assert.equal(active.moduleUntil.attendance,0)
    assert.deepEqual(active.trial,before.trial)
    assert.deepEqual(await inspect(b),otherBefore)
  })
  await t.test('重启后重新登录，晚到通知不重复延长，付费操作实际使用会员权益',async()=>{
    db.db.close();db=new Store(dbPath);store=recordStore(db)
    time+=2*86400000
    assert.deepEqual(await send('TRADE_FINISHED'),[200,'success'])
    const token=await login('alice@example.test')
    assert.equal((await inspect(token)).moduleUntil.cleaning,paidAt+30*86400000)
    const task='3'.repeat(64)
    for(const action of ['member-start','member-claim']){
      const result=await accounts().withMember(token,(s,owner,now)=>memberAction(s,owner,now,action,'cleaning',task))
      assert.equal(result.source,'member')
    }
    assert.deepEqual((await inspect(token)).trial,before.trial)
    const attendance=await checkout(accounts(),b,'attendance-month',config)
    assert.deepEqual(await send('TRADE_SUCCESS',{out_trade_no:attendance.order,trade_no:'20261202002'}),[200,'success'])
    const other=await inspect(b)
    assert.equal(other.moduleUntil.attendance,time+30*86400000)
    assert.equal(other.moduleUntil.cleaning,0)
  })
})
