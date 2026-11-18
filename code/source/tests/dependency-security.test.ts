import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const picomatch = require('picomatch') as { makeRe(pattern: string, options?: object): RegExp; parse(pattern: string): unknown }

void test('build glob parser rejects repeated extglobs before regular expression compilation', () => {
  for (const pattern of ['+(*a)', '+(*)', '*(*)', '**/+(*a).js', './+(*a)', '**/*(+(*a))', '+(a|b)', '*(@(a|b))']) {
    assert.throws(() => picomatch.makeRe(pattern), /JX_GLOB_REPETITION_BLOCKED/)
    assert.throws(() => picomatch.makeRe(pattern, { fastpaths: false }), /JX_GLOB_REPETITION_BLOCKED/)
    assert.throws(() => picomatch.parse(pattern), /JX_GLOB_REPETITION_BLOCKED/)
  }
  assert.ok(picomatch.makeRe('src/**/*.{ts,tsx}').test('src/attendance/help.tsx'))
  assert.ok(!picomatch.makeRe('src/**/*.{ts,tsx}').test('src/photo.png'))
})
