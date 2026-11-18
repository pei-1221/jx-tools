import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { CloudBaseStore, type CloudDatabase, type CloudTransaction, type CloudCollection } from '../server/cloudbase-store.ts'

/** Contract fake: document-only transactions, optimistic conflicts, SDK array/object return shapes. */
function database() {
  const records = new Map<string, object>(), versions = new Map<string, number>()
  let revision = 0
  const collection = (data: Map<string, object>, transactional: boolean, writes = new Set<string>()): CloudCollection => ({
    doc: id => ({
      get: async () => {
        if (!data.has(id)) throw Object.assign(new Error('absent'), { code: 'DOCUMENT_NOT_FOUND' })
        return { data: transactional ? structuredClone(data.get(id)) : [structuredClone(data.get(id))] }
      },
      set: async row => { data.set(id, structuredClone(row)); writes.add(id) },
      remove: async () => { data.delete(id); writes.add(id) },
    }),
    where: query => ({ orderBy: () => ({ skip: offset => ({ limit: count => ({ get: async () => ({
      data: [...data.entries()].sort(([a], [b]) => a.localeCompare(b)).filter(([, value]) => Object.entries(query).every(([k, v]) => (value as Record<string, unknown>)[k] === v)).slice(offset, offset + count).map(([, value]) => structuredClone(value)),
    }) }) }) }) }),
  })
  const db: CloudDatabase = {
    collection: () => collection(records, false),
    startTransaction: async (): Promise<CloudTransaction> => {
      const before = new Map(versions), snapshot = structuredClone(records), writes = new Set<string>()
      return {
        collection: () => collection(snapshot, true, writes),
        commit: async () => {
          if ([...writes].some(id => before.get(id) !== versions.get(id))) throw Object.assign(new Error('TRANSACTION_CONFLICT'), { code: 'DATABASE_TRANSACTION_CONFLICT' })
          for (const id of writes) { const row = snapshot.get(id); if (row) records.set(id, row); else records.delete(id); versions.set(id, ++revision) }
        },
        rollback: async () => undefined,
      }
    },
  }
  return { db, raw: () => [...records.values()] }
}

void test('CloudBase persists encrypted records across instances, handles document-not-found and index deletion', async () => {
  const fixture = database(), key = randomBytes(32).toString('hex')
  const first = new CloudBaseStore(fixture.db, key)
  assert.equal(await first.get('account', 'owner'), undefined)
  await first.put('account', 'owner', { name: 'private-owner', secret: 'private-value' })
  const second = new CloudBaseStore(fixture.db, key)
  assert.deepEqual(await second.list('account'), [{ name: 'private-owner', secret: 'private-value' }])
  assert.ok(!JSON.stringify(fixture.raw()).includes('private-value'))
  await assert.rejects(new CloudBaseStore(fixture.db, randomBytes(32).toString('hex')).get('account', 'owner'))
  await second.delete('account', 'owner')
  assert.deepEqual(await first.list('account'), [])
})

void test('CloudBase transaction failure rolls back records and indexes; competing insert cannot overwrite', async () => {
  const fixture = database(), key = randomBytes(32).toString('hex'), store = new CloudBaseStore(fixture.db, key)
  await assert.rejects(store.transaction(async () => {
    await store.put('account', 'owner', { name: 'owner' })
    await store.audit('test', 'must roll back', 'account')
    throw new Error('injected storage failure')
  }))
  assert.deepEqual(await store.list('account'), [])
  assert.deepEqual(await store.list('audit'), [])
  const other = new CloudBaseStore(fixture.db, key)
  const result = await Promise.allSettled([store.insert('otp', 'once', { n: 1 }), other.insert('otp', 'once', { n: 2 })])
  assert.equal(result.filter(r => r.status === 'fulfilled' && r.value).length, 1)
  assert.equal(await other.insert('otp', 'once', { n: 3 }), false)
  assert.notDeepEqual(await store.get('otp', 'once'), { n: 3 })
})

void test('CloudBase scans beyond one provider page and propagates permission failures', async () => {
  const fixture = database(), store = new CloudBaseStore(fixture.db, randomBytes(32).toString('hex'))
  for (let i = 0; i < 105; i++) await store.put('event', String(i), { i })
  assert.equal((await store.list('event')).length, 105)
  const blocked: CloudDatabase = { ...fixture.db, collection: () => { throw new Error('PERMISSION_DENIED') } }
  await assert.rejects(new CloudBaseStore(blocked, randomBytes(32).toString('hex')).get('account', 'owner'), /PERMISSION_DENIED/)
  assert.throws(() => new CloudBaseStore(fixture.db, randomBytes(32).toString('hex'), 'jx_help_cms'))
})

void test('CloudBase account index fence prevents snapshot write skew during uniqueness checks', async () => {
  const fixture = database(), key = randomBytes(32).toString('hex')
  const first = new CloudBaseStore(fixture.db, key), second = new CloudBaseStore(fixture.db, key)
  await first.put('account', 'a', { name: 'a', email: '' })
  await first.put('account', 'b', { name: 'b', email: '' })
  const assign = (store: CloudBaseStore, id: string) => store.transaction(async () => {
    const all = await store.list<{name:string;email:string}>('account')
    if (all.some(a => a.email === 'shared@example.test')) throw new Error('email already used')
    await store.put('account', id, { name: id, email: 'shared@example.test' })
  })
  const outcomes = await Promise.allSettled([assign(first, 'a'), assign(second, 'b')])
  assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal((await first.list<{email:string}>('account')).filter(a => a.email === 'shared@example.test').length, 1)
})
