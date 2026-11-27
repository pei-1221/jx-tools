import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { accountHttp } from '../server/user-account/http.ts'
import { EmailAccounts } from '../server/user-account/service.ts'
import { recordStore } from '../server/record-store.ts'
import { Store } from '../server/store.ts'

void test('same-origin login issues a private cookie, requires current consent, and accepts no project fields', async () => {
  const db = new Store(':memory:')
  let delivered = '', sends = 0
  const service = new EmailAccounts(recordStore(db),'ad'.repeat(32),'v2',async (_email,code) => { delivered = code; sends++ })
  const origin = 'https://example.test'
  const handle = accountHttp(service,origin,{terms:'Terms',privacy:'Privacy'})
  const server = createServer((req,res) => { void handle(req,res) })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/account/'
  const post = (path:string,body:object,source = origin,cookie = '') => fetch(base + path,{method:'POST',headers:{Origin:source,'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)})
  try {
    const email = 'account@example.test', version = 'v2'
    assert.match(await (await fetch(base + 'terms')).text(),/<p>Terms<\/p>/)
    assert.equal((await post('send',{ email,version },'https://other.test')).status,403)
    assert.equal((await post('send',{ email })).status,409)
    assert.equal((await post('send',{ email,version,rows:[] })).status,400)
    assert.equal(sends,0)
    const challenge = (await (await post('send',{email,version})).json()).challenge
    const response = await post('verify',{ email, version,challenge, code:delivered })
    const header = response.headers.get('set-cookie') ?? ''
    assert.match(header,/^__Host-jx-user=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/)
    const cookie = header.split(';')[0]
    const result = await response.json()
    assert.ok(result.user.id)
    assert.equal('token' in result,false)
    const session = await fetch(base + 'session',{headers:{Cookie:cookie}})
    assert.equal(session.headers.get('cache-control'),'no-store')
    assert.equal((await session.json()).user.id,result.user.id)
    assert.equal((await post('logout',{},origin,cookie)).status,200)
    assert.equal((await (await fetch(base + 'session',{headers:{Cookie:cookie}})).json()).user,null)
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); db.close() }
})

void test('封闭包只允许指定邮箱收码登录及退出，与旧会话和账号管理操作隔离', async () => {
  const db = new Store(':memory:')
  const store = recordStore(db)
  const mailbox = 'operator@example.test', other = 'other@example.test', version = 'closed-v1'
  const secret = 'ac'.repeat(32), origin = 'https://preview.example.test'
  const sent: { email: string; code: string; purpose: string }[] = []
  let previousCode = ''
  const general = new EmailAccounts(store, secret, version, async (_email, code) => { previousCode = code })
  const prior = await general.send(other, version, 'local')
  const previous = await general.verify(other, prior.challenge, previousCode, version, '')
  const service = new EmailAccounts(store, secret, version, async (email, code, purpose) => {
    sent.push({ email, code, purpose })
  }, Date.now, mailbox)
  const handler = accountHttp(service, origin, { terms: '测试使用说明', privacy: '测试数据说明' })
  const server = createServer((req, res) => { void handler(req, res) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/account/'
  const post = (action: string, body: object, cookie = '') => fetch(base + action, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  })
  try {
    assert.equal(await service.session(previous.token), null)
    assert.equal((await post('send', { email: other, version })).status, 403)
    assert.equal((await post('send', { email: 'operator+alias@example.test', version })).status, 403)
    for (const purpose of ['reset', 'email-old', 'email-new', 'set-password', 'delete']) {
      assert.equal((await post('send', { email: mailbox, version, purpose })).status, 403)
    }
    assert.equal((await post('send', { email: mailbox, version: 'older' })).status, 409)
    assert.equal(sent.length, 0)
    const request = await post('send', { email: ' Operator@Example.Test ', version })
    assert.equal(request.status, 200)
    const { challenge } = await request.json()
    assert.deepEqual(sent.map(({ email, purpose }) => ({ email, purpose })), [{ email: mailbox, purpose: 'login' }])
    const proof = { version, code: sent[0].code, challenge }
    assert.equal((await post('verify', { ...proof, email: other })).status, 403)
    assert.equal((await post('verify', { ...proof, email: mailbox, releaseOthers: true })).status, 403)
    const login = await post('verify', { ...proof, email: mailbox })
    assert.equal(login.status, 200)
    const { user } = await login.json()
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]
    assert.match(cookie, /^__Host-jx-user=[a-f0-9]{64}$/)
    const session = async () => (await (await fetch(base + 'session', { headers: { Cookie: cookie } })).json()).user
    assert.equal((await session()).id, user.id)
    assert.equal(await general.session(cookie.split('=')[1]), null)
    assert.equal((await post('verify', { ...proof, email: mailbox })).status, 400)
    for (const action of ['password-login', 'reset', 'set-password', 'change-password', 'change-email', 'revoke-others', 'delete']) {
      assert.equal((await post(action, {}, cookie)).status, 403)
    }
    assert.equal((await post('logout', {}, cookie)).status, 200)
    assert.equal(await session(), null)
    assert.equal((await general.session(previous.token))?.id, previous.user.id)
    assert.equal(sent.length, 1)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    db.close()
  }
})
