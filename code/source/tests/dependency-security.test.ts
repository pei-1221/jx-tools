import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const picomatch = require('picomatch') as { makeRe(pattern: string, options?: object): RegExp; parse(pattern: string): unknown }

void test('build glob parser rejects repeated extglobs before regular expression compilation', /* 重复扩展通配符须在编译正则前拦截。 */ () => {
  for (const pattern of ['+(*a)', '+(*)', '*(*)', '**/+(*a).js', './+(*a)', '**/*(+(*a))', '+(a|b)', '*(@(a|b))']) {
    assert.throws(/* 在默认及关闭快速路径的模式下验证重复扩展通配符被拦截。 */ () => picomatch.makeRe(pattern), /JX_GLOB_REPETITION_BLOCKED/)
    assert.throws(/* 在默认及关闭快速路径的模式下验证重复扩展通配符被拦截。 */ () => picomatch.makeRe(pattern, { fastpaths: false }), /JX_GLOB_REPETITION_BLOCKED/)
    assert.throws(/* 直接调用解析入口也应拒绝相同的通配输入。 */ () => picomatch.parse(pattern), /JX_GLOB_REPETITION_BLOCKED/)
  }
  assert.ok(picomatch.makeRe('src/**/*.{ts,tsx}').test('src/attendance/help.tsx'))
  assert.ok(!picomatch.makeRe('src/**/*.{ts,tsx}').test('src/photo.png'))
})
