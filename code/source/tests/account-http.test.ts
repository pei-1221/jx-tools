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
