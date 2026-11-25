import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource } from '../src/domain/attendance-workbench/types.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { makeMetricReports, metricMatrix, visibleMetricColumns } from '../src/domain/attendance-workbench/report-metrics.ts'

void test('late and early count once per employee/date; incomplete sessions do not invent anomalies', /* 同一员工同一天的迟到早退分别只计一次，缺卡不推算异常。 */ () => {
  for (const four of [false, true]) {
    const w = defaultWorkspace(four)
    if (four) w.rules.noonFrom = '11:30'
    const source: AttendanceSource = { layout: 'mapped', occupiedCells: 0, issues: [],
      employees: [{ id: '1', name: '甲', department: 'A' }, { id: '2', name: '乙', department: 'A' }],
      punches: [] }
    for (const employee of ['1', '2']) for (const [date, times] of [
      ['2026-10-01', four ? ['09:10', '11:50', '14:10', '17:50'] : ['09:10', '17:50']],
      ['2026-10-02', ['09:10']],
    ] as [string, string[]][]) {
      times.forEach(/* 将给定时刻录入指定员工日期，保留可追溯的合成打卡标识。 */ time => source.punches.push({ id: employee + date + time, employee, date, seconds: seconds(time), raw: time, cell: 'A1' }))
    }
    const days = calculateWorkbench(source, '2026-10', w)
    const original = structuredClone(days)
    const { dayMetrics, hourMetrics } = makeMetricReports(source, days, '2026-10', w)
    for (const row of dayMetrics.rows) {
      assert.equal(row.lateCount, 1)
      assert.equal(row.earlyCount, 1)
    }
    assert.equal(dayMetrics.total.lateCount, 2)
    assert.equal(dayMetrics.total.earlyCount, 2)
    assert.equal(hourMetrics.rows[0].late, four ? .33 : .17)
    assert.equal(hourMetrics.rows[0].early, four ? .33 : .17)
    const defaultDays = visibleMetricColumns(dayMetrics.columns, false, []).map(/* 提取报表指标的稳定键，用于核对显示列。 */ c => c.key)
    assert.ok(defaultDays.includes('lateCount') && defaultDays.includes('earlyCount'))
    const defaultHours = visibleMetricColumns(hourMetrics.columns, false, []).map(/* 提取报表指标的稳定键，用于核对显示列。 */ c => c.key)
    for (const key of ['late', 'early', 'overtime']) assert.ok(defaultHours.includes(key))
    assert.ok(!defaultHours.includes('worked'))
    assert.ok(!defaultDays.includes('leave0'))
    const matrix = metricMatrix(dayMetrics)
    assert.equal(matrix[1][matrix[0].indexOf('迟到次数')], 1)
    assert.equal(matrix.at(-1)![matrix[0].indexOf('早退次数')], 2)
    assert.deepEqual(days, original)
    const filtered = makeMetricReports({ ...source, employees: source.employees.slice(0, 1) }, days, '2026-10', w)
    assert.equal(filtered.dayMetrics.total.lateCount, 1)
  }
})
