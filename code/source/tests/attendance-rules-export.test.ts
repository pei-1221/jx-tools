import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import {
  isRestDate,
  plannedAttendance,
  setCalendarDate,
} from '../src/domain/attendance-workbench/calendar.ts'
import { attendanceExportName } from '../src/domain/attendance-export.ts'
void test('planned hours use four/two segment definitions and original calendar precedence', /* 按两卡或四卡分段及原日历优先级核算计划工时。 */ () => {
  const r = defaultWorkspace(true).rules
  assert.deepEqual(plannedAttendance(r, '2026-10'), {
    workDays: 22,
    restDays: 9,
    dailySeconds: 25200,
    expectedSeconds: 554400,
  })
  assert.equal(
    plannedAttendance({ ...r, mode: 'two' }, '2026-10').dailySeconds,
    32400
  )
  assert.equal(
    isRestDate('2026-10-03', { ...r, workDates: ['2026-10-03'] }),
    false
  )
  assert.equal(
    isRestDate('2026-10-03', {
      ...r,
      workDates: ['2026-10-03'],
      restDates: ['2026-10-03'],
    }),
    true
  )
})
void test('date toggles preserve other month overrides, never create conflicting lists, and restore regular schedule', /* 切换指定日期不能改其他月份、造成列表冲突，撤销后恢复常规排班。 */ () => {
  const r = {
    ...defaultWorkspace(true).rules,
    workDates: ['2026-11-01'],
    restDates: ['2026-11-02'],
  }
  const off = setCalendarDate(r, '2026-10-01', true)
  assert.equal(plannedAttendance(off, '2026-10').workDays, 21)
  const back = setCalendarDate(off, '2026-10-01', false)
  assert.deepEqual(back, r)
  const saturday = setCalendarDate(r, '2026-10-03', false)
  assert.ok(saturday.workDates.includes('2026-10-03'))
  assert.ok(!saturday.restDates.includes('2026-10-03'))
  assert.ok(saturday.workDates.includes('2026-11-01'))
  assert.ok(saturday.restDates.includes('2026-11-02'))
})
void test('plan rejects invalid times/windows and leap-year months are counted correctly', /* 拒绝异常时间与打卡窗口，检查闰年月份的天数。 */ () => {
  const r = defaultWorkspace(true).rules
  assert.throws(
    /** 用不合法的班次节点计算应出勤，检查规则校验。 */
    () =>
      plannedAttendance(
        {
          ...r,
          points: r.points.map(/* 仅修改首个节点的计划时间，构造顺序冲突。 */ (p, i) =>
            i === 0 ? { ...p, scheduled: '13:00' } : p
          ) as typeof r.points,
        },
        '2026-10'
      ),
    /窗口|顺序/
  )
  const plan = plannedAttendance(r, '2028-02')
  assert.equal(plan.workDays + plan.restDays, 29)
})
void test('rule preview changes never overwrite records, symbols or original rules', /* 预览规则改动时，保留补录、符号和原规则。 */ () => {
  const w = defaultWorkspace(true),
    before = structuredClone(w)
  plannedAttendance(w.rules, '2026-10')
  setCalendarDate(w.rules, '2026-10-12', true)
  assert.deepEqual(w, before)
})
void test('export names retain mandatory draft label and one xlsx extension', /* 导出文件名须保留草稿标识且只有一个工作簿扩展名。 */ () => {
  assert.equal(
    attendanceExportName(undefined, '2026-10', true),
    'JX考勤_2026-10_核对稿.xlsx'
  )
  assert.equal(
    attendanceExportName('员工工时.XLSX', '2026-10', true),
    '员工工时_核对稿.xlsx'
  )
  assert.equal(
    attendanceExportName('本月核对稿.xlsx', '2026-10', true),
    '本月核对稿.xlsx'
  )
  assert.equal(
    attendanceExportName(undefined, '2026-10', false),
    'JX考勤_2026-10.xlsx'
  )
})
void test('invalid Windows file names and empty names are rejected before download', /* 下载前拦截空文件名及 Windows 不允许的文件名。 */ () => {
  for (const name of [
    '',
    '  ',
    'a/b.xlsx',
    'a\\b.xlsx',
    'a:b.xlsx',
    'CON.xlsx',
    'a\u0000b.xlsx',
  ])
    assert.throws(/* 让非法文件名走实际命名流程，验证下载前拦截。 */ () => attendanceExportName(name, '2026-10', false))
})
