import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { currentSpace, initialGuest, loadProject, saveProject, switchSpace } from '../src/domain/local-project.ts'
import { createProject } from '../src/domain/project.ts'
import { EmailAccounts, sessionLifetime } from '../server/user-account/service.ts'
import { Store } from '../server/store.ts'
import { recordStore } from '../server/record-store.ts'

/** 在独立数据库和可控时钟下运行邮箱验证。 */
function setup() {
  const db = new Store(':memory:')
  let time = Date.now(), last = ''
  const accounts = new EmailAccounts(recordStore(db),'ab'.repeat(32),'terms-v1',async (_email,code) => { last = code }, () => time)
  const send = async (email: string) => {
    const { challenge } = await accounts.send(email,'terms-v1','local')
    const code = last
    return (old = '') => accounts.verify(email,challenge,code,'terms-v1',old)
  }
  return { accounts, send, db, advance: (ms: number) => { time += ms }, last:() => last }
}
void test('guest, A and B recover their own snapshots; an old tab stays invalid after A → B → A', async () => {
  globalThis.indexedDB = new IDBFactory()
  const file = (s: string) => createProject(new TextEncoder().encode('key\n' + s),s + '.csv','cleaning')
  const guest = file('guest'), a = file('A'), b = file('B')
  await saveProject(guest,undefined)
  const first = await switchSpace(initialGuest,'userA')
  assert.equal(await loadProject(undefined,first),undefined)
  await saveProject(a,undefined,undefined,first)
  const second = await switchSpace(first,'userB')
  assert.equal(await loadProject(undefined,second),undefined)
  await saveProject(b,undefined,undefined,second)
  const again = await switchSpace(second,'userA')
  await assert.rejects(loadProject(undefined,first),/身份/)
  await assert.rejects(saveProject(b,a,undefined,first),/身份/)
  await assert.rejects(switchSpace(second,null),/身份/)
  assert.deepEqual(await loadProject(undefined,again),a)
  const guestAgain = await switchSpace(again,null)
  assert.deepEqual(await currentSpace(),guestAgain)
  assert.deepEqual(await loadProject(undefined,guestAgain),guest)
})
void test('a save waiting for validation cannot write into a switched workspace', async () => {
  globalThis.indexedDB = new IDBFactory()
  const testProject = createProject(new TextEncoder().encode('x\n1'),'x.csv','attendance')
  let release!: () => void
  const saving = saveProject(testProject,undefined,() => new Promise<void>(resolve => { release = resolve }),initialGuest)
  const next = await switchSpace(initialGuest,'B')
  release()
  await assert.rejects(saving,/身份/)
  assert.equal(await loadProject(undefined,next),undefined)
})
void test('consent and retry limits survive failures; expired and replaced codes cannot sign in', async () => {
  const { accounts, send, advance, db, last } = setup()
  try {
    await assert.rejects(accounts.send('a@example.test','old','local'),/协议/)
    const item = await accounts.send('a@example.test','terms-v1','local')
    const code = last()
    await assert.rejects(accounts.send('a@example.test','terms-v1','local'),/一分钟/)
    for (let i=0;i<5;i++) await assert.rejects(accounts.verify('a@example.test',item.challenge,code === '111111' ? '222222' : '111111','terms-v1',''),/验证码/)
    await assert.rejects(accounts.verify('a@example.test',item.challenge,code,'terms-v1',''),/验证码/)
    advance(61_000)
    const stale = await send('a@example.test')
    advance(61_000)
    const expired = await send('a@example.test')
    await assert.rejects(stale(),/验证码/)
    advance(610_000)
    await assert.rejects(expired(),/验证码/)
  } finally { db.close() }
})
void test('single-use codes issue distinct server identities, revoke switched sessions and expire', async () => {
  const { accounts, send, advance, db } = setup()
  try {
    const signA = await send('A@example.test')
    const outcomes = await Promise.allSettled([signA(),signA()])
    assert.equal(outcomes.filter(x => x.status === 'fulfilled').length,1)
    const a = outcomes.find(x => x.status === 'fulfilled')!.value
    const b = await (await send('b@example.test'))(a.token)
    assert.notEqual(a.user.id,b.user.id)
    assert.equal(await accounts.session(a.token),null)
    assert.deepEqual(await accounts.session(b.token),b.user)
    const again = await (await send('a@example.test'))(b.token)
    assert.equal(again.user.id,a.user.id)
    assert.equal(await accounts.session(b.token),null)
    advance(sessionLifetime)
    assert.equal(await accounts.session(again.token),null)
  } finally { db.close() }
})
void test('three device limit releases one slot on logout; a failed quota check issues no session', async () => {
  const { accounts, send, db } = setup()
  try {
    const one = await (await send('a@example.test'))()
    await (await send('a@example.test'))()
    await (await send('a@example.test'))()
    const fourth = await send('a@example.test')
    await assert.rejects(fourth(),/三台/)
    await accounts.revoke(one.token)
    assert.ok((await fourth()).token)
  } finally { db.close() }
})
