import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { baselineDigests } from './helpers/attendance-baseline.ts'

void test('non-target attendance calculations and report values remain identical to approved bfba267', /* 将非目标考勤计算和报表与已确认基线逐项对照。 */ () => {
  const expected: unknown = JSON.parse(readFileSync(new URL('./fixtures/attendance-bfba267-unaffected.json', import.meta.url), 'utf8'))
  assert.deepEqual(baselineDigests('unchanged'), expected)
})
