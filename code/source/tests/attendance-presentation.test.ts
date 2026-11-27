import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { readAttendanceSource } from '../src/domain/attendance-workbench/source.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import {
  compactDailyHours,
  dayDisplayStatus,
  needsRestReview,
} from '../src/attendance/presentation.ts'
import type { DataVersion } from '../src/domain/project.ts'

const rows = JSON.parse(
  readFileSync(
    new URL('./fixtures/attendance-blocks.json', import.meta.url),
    'utf8'
  )
)
const input: DataVersion = {
  id: 'input',
  kind: 'source',
  label: '试岗',
  sheetName: 'Sheet1',
  rows,
  sourceRows: rows.slice(1).map(/* 将数据数组索引换算成含表头的工作表行号。 */ (_: unknown, i: number) => i + 2),
  date1904: false,
}
const source = readAttendanceSource(input, '2026-10', {
  shape: 'punches',
  employee: -1,
  date: -1,
  stamp: -1,
  arrival: -1,
  departure: -1,
})
const workspace = defaultWorkspace(true)
const days = calculateWorkbench(source, '2026-10', workspace)

void test('rest cards awaiting audit have explicit text; ordinary and reviewed rest remain distinct', /* 区分普通休息、休息日有卡待核对、已完成核对三种状态。 */ () => {
  const waiting = days.find(/* 查找休息日有卡、仍需人工核对的记录。 */ (d) => needsRestReview(d))!
  const ordinary = days.find(/* 查找没有打卡的普通休息日作参照。 */ (d) => d.rest && !d.punches.length)!
  assert.equal(dayDisplayStatus(waiting), '休息日有卡待审核')
  assert.equal(dayDisplayStatus(ordinary), '休息')
  const reviewed = {
    ...waiting,
    statuses: ['休息'] as typeof waiting.statuses,
    issues: [],
    pending: false,
  }
  assert.equal(needsRestReview(reviewed), false)
  assert.equal(dayDisplayStatus(reviewed), '休息')
})

void test('compact daily preview preserves report hours, includes all 31 dates and changes no export', /* 紧凑预览显示三十一天，既有工时和导出内容不变。 */ () => {
  const before = makeAttendanceReports(source, days, '2026-10', workspace)
  const employeeDays = days.filter(/* 挑选首位员工的全部日期。 */ (d) => d.employee === source.employees[0].id)
  const detailRows = [
    before.detailRows[0],
    ...before.detailRows
      .slice(1)
      .filter(/* 从导出中筛出同一员工的记录。 */ (row) => row[0] === employeeDays[0].employee),
  ]
  const snapshot = structuredClone(before)
  const compact = compactDailyHours(detailRows, employeeDays)
  assert.equal(compact.length, 32)
  assert.deepEqual(compact[0], [
    '日期',
    '上午状态',
    '上午打卡记录工时(h)',
    '下午状态',
    '下午打卡记录工时(h)',
    '因公外出(h)',
    '休假合计(h)',
    '认可工时(h)',
  ])
  compact.slice(1).forEach(/* 逐日对照紧凑表的日期、字段数量及值。 */ (row, i) => {
    const day = employeeDays[i]
    assert.equal(row.length, 8)
    assert.equal(row[0], day.date)
    assert.equal(
      row[2],
      day.sessions[0].pending
        ? '待核对'
        : Math.round(day.sessions[0].workedSeconds / 36) / 100
    )
    assert.equal(
      row[4],
      day.sessions[1].pending
        ? '待核对'
        : Math.round(day.sessions[1].workedSeconds / 36) / 100
    )
    assert.equal(
      row[7],
      String(Math.round(day.recognizedSeconds / 36) / 100) +
        (day.pending ? ' *' : '')
    )
  })
  assert.deepEqual(before, snapshot)
  assert.deepEqual(
    makeAttendanceReports(source, days, '2026-10', workspace),
    snapshot
  )
})
