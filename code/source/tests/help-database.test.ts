import { test } from 'node:test'
import assert from 'node:assert/strict'
import { documentData, readDocument } from '../src/help-admin/server/database-response.ts'

void test('CloudBase regular and transaction document reads retain revision and empty state', /* 普通及事务内文档读取均须保留修订号，正确识别空状态。 */ () => {
  const state = { revision: 7, publishedId: 'existing' }
  assert.deepEqual(documentData({ data: [state] }, false), state)
  assert.equal(documentData({ data: [] }, false), null)
  // node-sdk 4 uses data: object|null in transactions, data: array outside.
  assert.deepEqual(documentData({ data: state }, true), state)
  assert.equal(documentData({ data: null }, true), null)
  assert.throws(/* 让无效的普通或事务响应进入数据库适配器，验证处理异常。 */ () => documentData({ data: state }, false))
  assert.throws(/* 让无效的普通或事务响应进入数据库适配器，验证处理异常。 */ () => documentData({ data: 'invalid' }, true))
  assert.throws(/* 让无效的普通或事务响应进入数据库适配器，验证处理异常。 */ () => documentData({ data: undefined }, true))
})

void test('CloudBase missing document is an empty state, other failures cannot initialize over existing data', /* 仅明确的文档缺失算空状态，其他错误不能触发初始化覆盖。 */ async () => {
  const missing = { /* 模拟 SDK 明确报告文档不存在的情况。 */ get: async () => { throw Object.assign(Error('missing'), { code: 'DOCUMENT_NOT_FOUND' }) } }
  assert.equal(await readDocument(missing), null)
  assert.equal(await readDocument(missing, true), null)
  for (const code of ['PERMISSION_DENIED', 'DATABASE_NOT_FOUND', 'NETWORK_ERROR']) {
    const error = Object.assign(Error('failure'), { code })
    await assert.rejects(readDocument({ /* 模拟普通存储故障，与正常空文档区别处理。 */ get: async () => { throw error } }), error)
  }
})
