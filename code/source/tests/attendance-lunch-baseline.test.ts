import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { baselineDigests } from './helpers/attendance-baseline.ts'

// 基线已逐项核对：移除全零的旧请假时长及一般请假列后，其余计算和报表值与前版一致。
void test('non-target attendance calculations and report values match the approved baseline', /* 将非目标考勤计算和报表与已确认基线逐项对照。 */ () => {
  const expected: unknown = JSON.parse(readFileSync(new URL('./fixtures/attendance-bfba267-unaffected.json', import.meta.url), 'utf8'))
  assert.deepEqual(baselineDigests('unchanged'), expected)
})
