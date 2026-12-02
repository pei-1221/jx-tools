const { test } = require('node:test')
const assert = require('node:assert/strict')
const { generateKeyPairSync, sign } = require('node:crypto')
const { receiver } = require('./cloud/index.js')

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const config = { JX_SB_APP_ID: 'sandbox-app', JX_SB_SELLER_ID: 'sandbox-seller',
  JX_SB_ALIPAY_PUBLIC_KEY: publicKey.export({type: 'spki', format: 'der'}).toString('base64') }
const id = 'JXSB' + 'a'.repeat(32)
const walletId = 'wallet_sb_test'
function event(overrides = {}) {
  const fields = { app_id: config.JX_SB_APP_ID, seller_id: config.JX_SB_SELLER_ID, out_trade_no: id,
    trade_no: '2026120200000001', trade_status: 'TRADE_SUCCESS', total_amount: '19.90', ...overrides }
  const signed = Object.keys(fields).sort().map(k => k + '=' + fields[k]).join('&')
  const signature = sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64')
  return { httpMethod: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: new URLSearchParams({ ...fields, sign_type: 'RSA2', sign: signature }).toString() }
}
function setup() {
  const records = { [id]: { kind:'order', owner:'sb_test', product:'cleaning-month', cents:1990, status:'pending' },
    [walletId]: { kind:'wallet', owner:'sb_test', cleaningUntil:0, attendanceUntil:0 } }
  let failOrder = false
  const db = { runTransaction: async fn => {
    const copy = structuredClone(records)
    await fn({ collection(name) {
      assert.equal(name, 'jx_alipay_sandbox')
      return { doc(key) { return {
        get: async () => ({data: copy[key] ? [copy[key]] : []}),
        update: async changes => {
          if (failOrder && key === id) throw Error('database offline')
          Object.assign(copy[key], changes)
          return {updated: 1}
        },
      } } }
    } })
    Object.assign(records, copy)
  } }
  return { records, receive: receiver(() => db, config, () => 1000), fail: value => {failOrder = value} }
}
test('unsigned or malformed notifications never reach storage', async () => {
  let calls = 0
  const notify = receiver(() => {calls++}, config)
  const base = event()
  for (const request of [{}, {...base,httpMethod:'GET'}, {...base, headers:{}},
    {...base, body:'trade_status=TRADE_SUCCESS'}, {...base, body:base.body + '&total_amount=19.90'},
    {...base,body:base.body.replace('19.90','19.91')}, event({total_amount:'0.01'}), event({app_id:'other'}),
    event({seller_id:'other'}), event({out_trade_no:'live-order'}), event({trade_status:'UNKNOWN'})]) {
    assert.equal((await notify(request)).body, 'failure')
  }
  assert.equal(calls, 0)
})
test('grant only once; state is atomic, renewable and module-specific', async () => {
  const { records, receive, fail } = setup()
  for (const status of ['WAIT_BUYER_PAY', 'TRADE_CLOSED']) {
    assert.equal((await receive(event({trade_status:status}))).body, 'success')
    assert.equal(records[walletId].cleaningUntil, 0)
  }
  fail(true)
  assert.equal((await receive(event())).body, 'failure')
  assert.equal(records[walletId].cleaningUntil, 0)
  fail(false)
  records[walletId].cleaningUntil = 2000
  const base = event()
  assert.equal((await receive({...base,isBase64Encoded:true,body:Buffer.from(base.body).toString('base64')})).body, 'success')
  assert.equal((await receive(event({trade_status:'TRADE_FINISHED'}))).body, 'success')
  assert.equal((await receive(event({trade_no:'2026120200000002'}))).body, 'failure')
  assert.equal(records[walletId].cleaningUntil, 2000 + 30 * 86400000)
  assert.equal(records[walletId].attendanceUntil, 0)
  assert.equal(records[id].status, 'paid')
  assert.equal((await receive(event({out_trade_no:'JXSB' + 'b'.repeat(32)}))).body, 'failure')
})
