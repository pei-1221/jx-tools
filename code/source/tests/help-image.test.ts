import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { validatePng } from '../src/help-admin/server/png.ts'
void test('help upload accepts real screenshots and rejects damaged, oversized and non-PNG files', () => {
  const png = readFileSync(new URL('../src/attendance/help-shots/entry.png', import.meta.url))
  assert.ok(validatePng(png.toString('base64')).length > 100)
  const bad = Buffer.from(png); bad[40] ^= 1
  assert.throws(() => validatePng(bad.toString('base64')))
  assert.throws(() => validatePng(png.subarray(0, -8).toString('base64')))
  assert.throws(() => validatePng(Buffer.from('<svg onload="alert(1)"></svg>').toString('base64')))
  assert.throws(() => validatePng('A'.repeat(1_500_000)))
})
