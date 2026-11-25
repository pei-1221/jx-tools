import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, equals } from '../server/store.ts'
import { recordStore } from '../server/record-store.ts'
import { limited } from '../server/rate-limit.ts'

void test('constant-time comparison accepts arbitrary input without byte-length exceptions', /* 不等长输入也应安全比较，避免比较时抛出长度异常。 */ () => {
  assert.equal(equals('é', 'a'), false)
  assert.equal(equals('ok', 'ok'), true)
})

void test('rate limits are persisted and shared across service instances', /* 在两个服务实例之间验证限流计数持久化。 */ async () => {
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

void test('async storage serializes transactions and rolls back failed writes', /* 异步存储应串行提交事务，并在写入失败时回滚。 */ async () => {
  const sqlite = new Store(':memory:')
  const store = recordStore(sqlite)
  try {
    await store.put('counter', 'one', { n: 0 })
    await Promise.all(Array.from({ length: 8 }, /* 并行发起多个事务读取并增加同一计数器。 */ () => store.transaction(/* 读取当前计数，等待制造交错，再写回增量。 */ async () => {
      const value = await store.get<{ n: number }>('counter', 'one')
      await new Promise(/* 延后继续写入，让并发读改写有机会交错。 */ resolve => setTimeout(resolve, 2))
      await store.put('counter', 'one', { n: value!.n + 1 })
    })))
    assert.equal((await store.get<{ n: number }>('counter', 'one'))!.n, 8)
    await assert.rejects(store.transaction(/* 更新计数器后注入失败，验证未提交的改动会回滚。 */ async () => {
      await store.put('counter', 'one', { n: 99 })
      throw new Error('injected failure')
    }))
    assert.equal((await store.get<{ n: number }>('counter', 'one'))!.n, 8)
  } finally { sqlite.close() }
})
