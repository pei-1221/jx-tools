import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildAttendanceDays, classifyAttendance, exportMonthlyAttendance, selectAttendanceCards } from '../src/domain/attendance.ts'
import { importWorkbook, readWorksheet } from '../src/domain/spreadsheet.ts'

void test('D0 takes the earliest arrival and latest departure and requires conflict confirmation', /* 到岗取最早、离岗取最晚，冲突必须经确认。 */ () => {
  const workbook = importWorkbook(readFileSync(new URL('../docs/acceptance/d0/attendance.csv', import.meta.url)), 'attendance.csv')
  const days = buildAttendanceDays(readWorksheet(workbook, workbook.SheetNames[0]), '2026-10', ['2026-10-12'])
  const shift = { start: 540, end: 1050, grace: 0, inFrom: 480, inTo: 840, outFrom: 720, outTo: 1140 }
  const results = days.map(/* 按班次规则为每日数据选择有效打卡。 */ day => selectAttendanceCards(day, shift))
  assert.deepEqual(results.slice(0, 3).map(/* 提取到岗和离岗时刻，与人工选择结果比较。 */ result => [result.checkIn?.time, result.checkOut?.time]), [
    ['08:45:00', '17:50:00'], ['09:08:00', '17:20:00'], ['08:50:00', undefined],
  ])
  assert.deepEqual(results.slice(0, 3).map(/* 按已选节点核算当天状态。 */ result => classifyAttendance(result.selection, shift)), [
    { status: 'complete', lateMinutes: 0, earlyMinutes: 0 },
    { status: 'complete', lateMinutes: 8, earlyMinutes: 10 },
    { status: 'missing-card', missingIn: false, missingOut: true },
  ])
  assert.equal(exportMonthlyAttendance(results.map(/* 取出供报表导出使用的选卡结果。 */ result => result.selection), /* 冲突未确认时若写入器被调用，立即令测试失败。 */ () => assert.fail()).status, 'blocked')
  const confirmed = selectAttendanceCards(days[3], shift, 'out')
  assert.equal(confirmed.checkOut?.sourceRow, 9)
  assert.deepEqual(classifyAttendance(confirmed.selection, shift), {
    status: 'missing-card', missingIn: true, missingOut: false,
  })
  assert.equal(exportMonthlyAttendance([...results.slice(0, 3), confirmed].map(/* 取出供报表导出使用的选卡结果。 */ result => result.selection), /* 提供返回成功标记的写入器，确认冲突解决后的导出路径。 */ () => 'ok').status, 'exported')
})
