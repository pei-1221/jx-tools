import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { CloudDocuments } from '../server/cloud/documents.ts'
import type { CloudDatabase } from '../server/cloud/documents.ts'
import { SqliteDocuments } from '../server/documents.ts'
import { CloudSupportStore } from '../server/cloud-support.ts'
import { validateFeedback, validateUpdate } from '../src/admin/contracts.ts'
import { token } from '../server/auth.ts'
import { TelemetryClient } from '../src/operations/client.ts'

void test('cloud write/read/delete and transaction error codes cannot be mistaken for success', async () => {
  const failure = { code: 'DATABASE_REQUEST_FAILED', data: undefined }
  const db = {
    collection: () => ({
      doc: () => ({
        get: async () => failure,
        set: async () => failure,
        remove: async () => failure,
      }),
    }),
    runTransaction: async () => failure,
  } as unknown as CloudDatabase
  const documents = new CloudDocuments(db)
  await assert.rejects(documents.get('test'), /失败/)
  await assert.rejects(documents.set('test', { kind: 'test' }), /失败/)
  await assert.rejects(documents.delete('test'), /失败/)
  await assert.rejects(
    documents.transaction(async () => 'ok'),
    /失败/,
  )
})

void test('cloud adapter preserves JSON literally and passes transaction return values without an envelope', async () => {
  const data = new Map<string, Record<string, unknown>>()
  const raw = {
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ data: data.has(id) ? [data.get(id)] : [] }),
        set: async (value: Record<string, unknown>) => {
          data.set(id, value)
          return { updated: 1 }
        },
        remove: async () => {
          data.delete(id)
          return { deleted: 1 }
        },
      }),
    }),
  }
  const db = {
    ...raw,
    runTransaction: async <T>(fn: (tx: typeof raw) => Promise<T>) => fn(raw),
  } as unknown as CloudDatabase
  const documents = new CloudDocuments(db),
    value = JSON.parse(
      '{"kind":"test","nested":{"__proto__":{"polluted":true}},"text":"=1+1"}',
    ) as { kind: string }
  await documents.set('literal', value)
  assert.equal(typeof data.get('literal')?.payload, 'string')
  assert.deepEqual(await documents.get('literal'), value)
  assert.equal(
    await documents.transaction(async (tx) => {
      await tx.set('other', { kind: 'test' })
      return 42
    }),
    42,
  )
  await documents.delete('literal')
  assert.equal(await documents.get('literal'), undefined)
})

void test('CloudBase compatibility shims block prototype paths and retain normal nested set/unset', () => {
  const require = createRequire(
    new URL('../server/cloud/package.json', import.meta.url),
  )
  const set = require('lodash.set') as (
    target: object,
    path: string,
    value: unknown,
  ) => unknown
  const unset = require('lodash.unset') as (
    target: object,
    path: string,
  ) => unknown
  const target: { rows?: { value?: number }[] } = {}
  set(target, 'rows[0].value', 12)
  assert.equal(target.rows?.[0].value, 12)
  unset(target, 'rows[0].value')
  assert.equal(target.rows?.[0].value, undefined)
  set(target, '__proto__.jxPolluted', true)
  set(target, 'constructor.prototype.jxPolluted', true)
  assert.equal(
    Object.getOwnPropertyDescriptor(Object.prototype, 'jxPolluted'),
    undefined,
  )
  unset(target, 'constructor.prototype.toString')
  assert.equal(typeof Object.prototype.toString, 'function')
  const sdk = require('@cloudbase/node-sdk') as {
    init: (value: object) => { database(): unknown }
  }
  assert.ok(sdk.init({ env: 'synthetic-test' }).database())
})

void test('cloud feedback adapter commits once, protects receipts, detects revisions and retains records on rollback', async () => {
  const db = new SqliteDocuments(':memory:'),
    store = new CloudSupportStore(db)
  const input = validateFeedback({
    requestId: randomUUID(),
    receiptKey: token(),
    consent: true,
    module: 'attendance',
    category: 'difficulty',
    title: '合成测试',
    description: '测试反馈',
    steps: '',
    expected: '',
    actual: '',
    contact: '秘密联系方式',
    version: 'test',
    environment: 'test',
    report: {
      name: '合成.xlsx',
      sheets: [{ name: 'A', rows: [['=1+1', -2]] }],
    },
  })
  try {
    const receipt = await store.submit(input)
    assert.deepEqual(await store.submit(input), receipt)
    assert.equal((await store.dashboard()).total, 1)
    await assert.rejects(store.submit({ ...input, title: '不同内容' }), /变化/)
    await assert.rejects(store.lookup(receipt.id, token()), /无效/)
    assert.ok(
      !JSON.stringify(
        await store.lookup(receipt.id, input.receiptKey),
      ).includes('联系方式'),
    )
    const update = validateUpdate({
      revision: 0,
      status: 'resolved',
      priority: 'normal',
      owner: 'admin',
      tags: '合成',
      reply: '已处理',
      note: '内部记录',
    })
    const results = await Promise.allSettled([
      store.update(receipt.id, update, 'admin'),
      store.update(receipt.id, update, 'admin'),
    ])
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
    const detail = await store.detail(receipt.id, 'admin')
    assert.equal(detail.notes.length, 1)
    assert.equal(detail.ticket.revision, 1)
    assert.deepEqual(detail.report, input.report)
    assert.equal(
      (await store.lookup(receipt.id, input.receiptKey)).reply,
      '已处理',
    )
    await store.removeReport(receipt.id, 1, 'admin')
    assert.equal((await store.detail(receipt.id, 'admin')).report, undefined)
    assert.equal((await store.dashboard()).total, 1)
    const before = await store.list(new URLSearchParams())
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.delete('ticket:' + receipt.id)
        throw Error('simulated quota')
      }),
    )
    assert.deepEqual(await store.list(new URLSearchParams()), before)
  } finally {
    db.close()
  }
})

void test('withdrawal invalidates consent captured at task start, aborts in flight and prevents replay after reconsent', async () => {
  let signal: AbortSignal | undefined,
    rejectSend: ((e: Error) => void) | undefined,
    calls = 0
  const client = new TelemetryClient({
    online: () => true,
    send: async (_, s) => {
      calls++
      signal = s
      await new Promise<void>((_, reject) => {
        rejectSend = reject
      })
    },
  })
  const absent = client.capture()
  client.setConsent(true)
  assert.equal(client.unchanged(absent), false)
  const old = client.capture()
  assert.equal(client.unchanged(old), true)
  client.record({
    id: randomUUID(),
    module: 'attendance',
    operation: 'import',
    result: 'success',
    durationMs: 1,
    version: 'V41-ops2',
  })
  const pending = client.flush()
  client.setConsent(false)
  assert.equal(signal?.aborted, true)
  client.setConsent(true)
  assert.equal(client.unchanged(old), false)
  rejectSend?.(Error('aborted'))
  await pending
  await client.flush()
  assert.equal(calls, 1)
})
