import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { createProject } from '../src/domain/project.ts'
import { initialGuest, loadProject, saveProject, switchSpace } from '../src/domain/local-project.ts'
import { EmailAccounts, type MailPurpose } from '../server/user-account/service.ts'
import { recordStore } from '../server/record-store.ts'
import { Store } from '../server/store.ts'

const oldPass = 'first secret phrase 0421', newPass = 'second secret phrase 3058', email = 'a@example.test', dest = 'new@example.test'
/** 使用隔离的示例账号和可控时钟验证完整的身份生命周期。 */
function fixture() {
  const db = new Store(':memory:')
  let now = Date.now(), delivered = ''
  const service = new EmailAccounts(recordStore(db), 'cd'.repeat(32), 'v1', async (_email, code) => { delivered = code }, () => now)
  async function proof(purpose: MailPurpose, token = '', addr = email) {
    now += 61_000
    const result = await service.send(addr, 'v1', 'test', purpose, token)
    return { ...result, code: delivered }
  }
  async function login(addr = email) {
    const p = await proof('login', '', addr)
    return service.verify(addr, p.challenge, p.code, 'v1', '')
  }
  return { service, db, proof, login }
}

void test('existing OTP account keeps identity through password setup, change, recovery and double-confirmed email change', async () => {
  const { service: s, db, proof, login } = fixture()
  try {
    const first = await login(), second = await login()
    const p = await proof('set-password', first.token)
    const set = await s.passwordByCode('set-password', email, first.token, p, oldPass, 'v1')
    assert.ok('user' in set); assert.equal(set.user.id, first.user.id)
    assert.equal(await s.session(first.token), null); assert.equal(await s.session(second.token), null)
    const other = await s.passwordLogin(email, oldPass, 'v1', 'test', '')
    const changed = await s.changePassword(set.token, oldPass, newPass, 'test')
    assert.equal(await s.session(other.token), null)
    await assert.rejects(s.passwordLogin(email, oldPass, 'v1', 'test', ''))
    const reset = await proof('reset')
    assert.deepEqual(await s.passwordByCode('reset', email, '', reset, oldPass, 'v1'), { ok: true })
    assert.equal(await s.session(changed.token), null)
    await assert.rejects(s.passwordByCode('reset', email, '', reset, newPass, 'v1'))
    const signed = await s.passwordLogin(email, oldPass, 'v1', 'test', '')
    const old = await proof('email-old', signed.token, dest), target = await proof('email-new', signed.token, dest)
    await assert.rejects(s.changeEmail(signed.token, 'unrelated@example.test', old, target))
    const rebound = await s.changeEmail(signed.token, dest, old, target)
    assert.equal(rebound.user.id, first.user.id); assert.equal(await s.session(signed.token), null)
    await assert.rejects(s.passwordLogin(email, oldPass, 'v1', 'test', ''))
    assert.equal((await s.passwordLogin(dest, oldPass, 'v1', 'test', '')).user.id, first.user.id)
  } finally { db.close() }
})
void test('only a fresh deletion proof closes the account and recreated accounts get a new local namespace', async () => {
  const { service: s, db, proof, login } = fixture()
  try {
    const first = await login(), other = await login()
    const ordinary = await proof('login')
    await assert.rejects(s.erase(first.token, ordinary))
    const deletion = await proof('delete', first.token)
    await assert.rejects(s.erase(other.token, deletion))
    await s.erase(first.token, deletion)
    assert.equal(await s.session(other.token), null)
    assert.equal(await s.session(first.token), null)
    assert.equal((await recordStore(db).entries('public-user')).length, 0)
    assert.equal((await recordStore(db).entries('public-session')).length, 0)
    const next = await login()
    assert.notEqual(next.user.id, first.user.id)
    globalThis.indexedDB = new IDBFactory()
    globalThis.IDBKeyRange = IDBKeyRange
    const sample = createProject(new TextEncoder().encode('key\n1'), 'sample.csv', 'cleaning')
    await saveProject(sample, undefined, undefined, initialGuest)
    const local = await switchSpace(initialGuest, first.user.id)
    await saveProject(sample, undefined, undefined, local)
    const guest = await switchSpace(local, null)
    assert.deepEqual(await loadProject(undefined, guest), sample)
    const fresh = await switchSpace(guest, next.user.id)
    assert.equal(await loadProject(undefined, fresh), undefined)
    const previous = await switchSpace(fresh, first.user.id)
    assert.deepEqual(await loadProject(undefined, previous), sample)
    const cleared = await switchSpace(previous, null, true)
    assert.deepEqual(await loadProject(undefined, cleared), sample)
    assert.equal(await loadProject(undefined, await switchSpace(cleared, first.user.id)), undefined)
  } finally { db.close() }
})
void test('verified mailbox can recover a full device list; resetting an unknown address never creates an account', async () => {
  const { service: s, db, proof, login } = fixture()
  try {
    const unknown = await proof('reset')
    await assert.rejects(s.passwordByCode('reset', email, '', unknown, oldPass, 'v1'))
    const first = await login(), second = await login(), third = await login()
    const fourth = await proof('login')
    const result = await s.verify(email, fourth.challenge, fourth.code, 'v1', '', true)
    for (const previous of [first, second, third]) assert.equal(await s.session(previous.token), null)
    const other = await login()
    assert.equal((await s.revokeOthers(result.token)).devices, 1)
    assert.equal(await s.session(other.token), null)
  } finally { db.close() }
})
