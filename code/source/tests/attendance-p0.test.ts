import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildAttendanceDays, classifyAttendance, exportMonthlyAttendance, selectAttendanceCards } from '../src/domain/attendance.ts'
import { importWorkbook, readWorksheet } from '../src/domain/spreadsheet.ts'

void test('D0 takes the earliest arrival and latest departure and requires conflict confirmation', () => {
  const workbook = importWorkbook(readFileSync(new URL('../docs/acceptance/d0/attendance.csv', import.meta.url)), 'attendance.csv')
  const days = buildAttendanceDays(readWorksheet(workbook, workbook.SheetNames[0]), '2026-10', ['2026-10-12'])
  const shift = { start: 540, end: 1050, grace: 0, inFrom: 480, inTo: 840, outFrom: 720, outTo: 1140 }
  const results = days.map(day => selectAttendanceCards(day, shift))
  assert.deepEqual(results.slice(0, 3).map(result => [result.checkIn?.time, result.checkOut?.time]), [
    ['08:45:00', '17:50:00'], ['09:08:00', '17:20:00'], ['08:50:00', undefined],
  ])
  assert.deepEqual(results.slice(0, 3).map(result => classifyAttendance(result.selection, shift)), [
    { status: 'complete', lateMinutes: 0, earlyMinutes: 0 },
    { status: 'complete', lateMinutes: 8, earlyMinutes: 10 },
    { status: 'missing-card', missingIn: false, missingOut: true },
  ])
  assert.equal(exportMonthlyAttendance(results.map(result => result.selection), () => assert.fail()).status, 'blocked')
  const confirmed = selectAttendanceCards(days[3], shift, 'out')
  assert.equal(confirmed.checkOut?.sourceRow, 9)
  assert.deepEqual(classifyAttendance(confirmed.selection, shift), {
    status: 'missing-card', missingIn: true, missingOut: false,
  })
  assert.equal(exportMonthlyAttendance([...results.slice(0, 3), confirmed].map(result => result.selection), () => 'ok').status, 'exported')
})
