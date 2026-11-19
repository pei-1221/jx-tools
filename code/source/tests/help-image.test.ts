import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { validatePng } from '../src/help-admin/server/png.ts'
void test('help upload accepts real screenshots and rejects damaged, oversized and non-PNG files', /* 上传只接收正常截图，拒绝损坏、超限和非 PNG 文件。 */ () => {
  const png = readFileSync(new URL('../src/attendance/help-shots/entry.png', import.meta.url))
  assert.ok(validatePng(png.toString('base64')).length > 100)
  const bad = Buffer.from(png); bad[40] ^= 1
  assert.throws(/* 拒绝内容已经损坏的 PNG 图片。 */ () => validatePng(bad.toString('base64')))
  assert.throws(/* 截去尾部数据后不得把图片标为有效。 */ () => validatePng(png.subarray(0, -8).toString('base64')))
  assert.throws(/* 以非 PNG 文本内容冒充图片时须拒绝。 */ () => validatePng(Buffer.from('<svg onload="alert(1)"></svg>').toString('base64')))
  assert.throws(/* 超过上传上限的编码内容应被拦截。 */ () => validatePng('A'.repeat(1_500_000)))
})
