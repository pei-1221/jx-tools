import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

void test('published help only returns success when every referenced cloud image has a signed URL', /* 用本地 SDK 替身验证正文和配图是否作为一个可读版本交付。 */ async () => {
  const id = 'asset:00000000-0000-4000-9000-000000000001'
  const publishedId = '00000000-0000-4000-9000-000000000002'
  const signed = 'https://fixture.tcb.qcloud.la/help.png'
  const document = { schema: 1, categories: [{ id: 'demo', title: '合成' }],
    articles: [{ id: 'a', categoryId: 'demo', title: '说明', steps: [{ id: 's', title: '步骤', text: '查看图片', image: id }], result: '', related: [] }] }
  const rows: Record<string, unknown> = {
    state: { publishedId }, ['version-' + publishedId]: { id: publishedId, document },
    [id.replace(':', '-')]: { id, fileId: 'fixture-file' },
  }
  let fileList = [{ fileID: 'fixture-file', tempFileURL: signed }]
  const database = { collection: /* 只提供公开阅读需要的只读集合。 */ () => ({
    doc: /* 按测试的文档主键提供单条读取。 */ (key: string) => ({
      get: /* 模拟云数据库普通文档读取的数组响应。 */ async () => ({ data: [rows[key]] }),
    }),
  }) }
  const app = {
    database: /* 所有读取均限定到测试记录。 */ () => database,
    getTempFileURL: /* 返回当前场景设置的素材签名结果。 */ async () => ({ fileList }),
  }
  const hook = registerHooks({
    /** 仅替换云 SDK 模块，保持云函数入口和帮助验证代码原样执行。 */
    resolve(specifier, context, nextResolve) {
      if (specifier === '@cloudbase/node-sdk') return {
        url: 'data:text/javascript,export default globalThis.jxHelpPublicImageFixture', shortCircuit: true,
      }
      return nextResolve(specifier, context)
    },
  })
  const previous = process.env.HELP_ENV_ID
  try {
    Object.defineProperty(globalThis, 'jxHelpPublicImageFixture', {
      value: { init: /* 创建面向内存数据的云应用。 */ () => app }, configurable: true,
    })
    process.env.HELP_ENV_ID = 'local-test-only'
    const { main } = await import('../src/help-admin/server/index.ts')
    const readable = await main({ httpMethod: 'GET' })
    assert.equal(readable.statusCode, 200)
    assert.deepEqual(JSON.parse(readable.body!).images, { [id]: signed })
    for (const unavailable of [[], [{ fileID: 'fixture-file', tempFileURL: '' }]]) {
      fileList = unavailable
      const missing = await main({ httpMethod: 'GET' })
      assert.equal(missing.statusCode, 503)
      assert.equal(JSON.parse(missing.body!).document, undefined)
    }
  } finally {
    hook.deregister()
    Reflect.deleteProperty(globalThis, 'jxHelpPublicImageFixture')
    if (previous === undefined) delete process.env.HELP_ENV_ID
    else process.env.HELP_ENV_ID = previous
  }
})
