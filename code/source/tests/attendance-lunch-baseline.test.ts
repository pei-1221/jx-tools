import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { baselineDigests } from './helpers/attendance-baseline.ts'

void test('without the lunch option, full source calculation and all reports match GitHub 5de7c26 exactly', () => {
  const expected: unknown = JSON.parse(readFileSync(new URL('./fixtures/attendance-5de7c26-digests.json', import.meta.url), 'utf8'))
  assert.deepEqual(baselineDigests(), expected)
})
