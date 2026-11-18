import { test } from 'node:test'
import assert from 'node:assert/strict'
import { documentData, readDocument } from '../src/help-admin/server/database-response.ts'

void test('CloudBase regular and transaction document reads retain revision and empty state', () => {
  const state = { revision: 7, publishedId: 'existing' }
  assert.deepEqual(documentData({ data: [state] }, false), state)
  assert.equal(documentData({ data: [] }, false), null)
  // node-sdk 4 uses data: object|null in transactions, data: array outside.
  assert.deepEqual(documentData({ data: state }, true), state)
  assert.equal(documentData({ data: null }, true), null)
  assert.throws(() => documentData({ data: state }, false))
  assert.throws(() => documentData({ data: 'invalid' }, true))
  assert.throws(() => documentData({ data: undefined }, true))
})

void test('CloudBase missing document is an empty state, other failures cannot initialize over existing data', async () => {
  const missing = { get: async () => { throw Object.assign(Error('missing'), { code: 'DOCUMENT_NOT_FOUND' }) } }
  assert.equal(await readDocument(missing), null)
  assert.equal(await readDocument(missing, true), null)
  for (const code of ['PERMISSION_DENIED', 'DATABASE_NOT_FOUND', 'NETWORK_ERROR']) {
    const error = Object.assign(Error('failure'), { code })
    await assert.rejects(readDocument({ get: async () => { throw error } }), error)
  }
})
