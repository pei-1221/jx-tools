import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyAttendance, exportMonthlyAttendance } from '../src/domain/attendance.ts'
import { findEmptyRemarkRows } from '../src/domain/cleaning.ts'

const shift = { start: 9 * 60, end: 17 * 60 + 30, grace: 0 }

void test('P0-01 recognizes an empty remark without filling or removing it', () => {
  const remarks = Object.freeze(['保留', '保留', '', '保留', '保留'])
  assert.deepEqual(findEmptyRemarkRows(remarks), [2])
  assert.equal(remarks.length, 5)
  assert.equal(remarks[2], '')
})

void test('P0-04 counts a missing card without marking the known side late or early', () => {
  const a02 = classifyAttendance({ status: 'resolved', checkIn: 548, checkOut: 1040 }, shift)
  assert.deepEqual(a02, { status: 'complete', lateMinutes: 8, earlyMinutes: 10 })

  const a03 = classifyAttendance({ status: 'resolved', checkIn: 530, checkOut: null }, shift)
  assert.deepEqual(a03, { status: 'missing-card', missingIn: false, missingOut: true })

  const a04 = classifyAttendance({ status: 'resolved', checkIn: null, checkOut: 780 }, shift)
  assert.deepEqual(a04, { status: 'missing-card', missingIn: true, missingOut: false })
  assert.deepEqual(classifyAttendance({ status: 'resolved', checkIn: 548, checkOut: null }, shift),
    { status: 'missing-card', missingIn: false, missingOut: true })
})

void test('P0-04 blocks writing the report until every card conflict is confirmed', () => {
  const a03 = { status: 'resolved', checkIn: 530, checkOut: null } as const
  const a04 = { status: 'unconfirmed-conflict' } as const
  const blocked = exportMonthlyAttendance([a03, a04], () => assert.fail('Writer called before confirmation'))
  assert.deepEqual(blocked, { status: 'blocked', reason: '请先确认所有取卡冲突，再导出正式月报。' })
  assert.deepEqual(exportMonthlyAttendance([a03, { status: 'resolved', checkIn: null, checkOut: 780 }], rows => rows.length),
    { status: 'exported', value: 2 })
})
