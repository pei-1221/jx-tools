import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, equals } from '../server/store.ts'
import { recordStore } from '../server/record-store.ts'
import { limited } from '../server/rate-limit.ts'

void test('constant-time comparison accepts arbitrary input without byte-length exceptions', () => {
  assert.equal(equals('é', 'a'), false)
  assert.equal(equals('ok', 'ok'), true)
})

void test('rate limits are persisted and shared across service instances', async () => {
  const sqlite = new Store(':memory:')
  try {
    const first = recordStore(sqlite), second = recordStore(sqlite)
    assert.equal(await limited(first, 'login:user', 2, 1000), false)
    assert.equal(await limited(second, 'login:user', 2, 1001), false)
    assert.equal(await limited(first, 'login:user', 2, 1002), true)
    assert.equal(await limited(second, 'login:user', 2, 62000), false)
    assert.ok(!JSON.stringify(sqlite.entries('rate-limit')).includes('login:user'))
  } finally { sqlite.close() }
})

void test('async storage serializes transactions and rolls back failed writes', async () => {
  const sqlite = new Store(':memory:')
  const store = recordStore(sqlite)
  try {
    await store.put('counter', 'one', { n: 0 })
    await Promise.all(Array.from({ length: 8 }, () => store.transaction(async () => {
      const value = await store.get<{ n: number }>('counter', 'one')
      await new Promise(resolve => setTimeout(resolve, 2))
      await store.put('counter', 'one', { n: value!.n + 1 })
    })))
    assert.equal((await store.get<{ n: number }>('counter', 'one'))!.n, 8)
    await assert.rejects(store.transaction(async () => {
      await store.put('counter', 'one', { n: 99 })
      throw new Error('injected failure')
    }))
    assert.equal((await store.get<{ n: number }>('counter', 'one'))!.n, 8)
  } finally { sqlite.close() }
})
