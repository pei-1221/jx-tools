import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { utils, write } from 'xlsx'
import { createProject, versionById } from '../src/domain/project.ts'
import {
  persistAttendance,
  updateAttendanceWorkspace,
} from '../src/domain/attendance-project.ts'
import type { Project } from '../src/domain/project.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import {
  saveSupplement,
  removeSupplement,
} from '../src/domain/attendance-workbench/records.ts'

/** 读取员工区块样例，构建可保存和重算的考勤项目。 */
function setup() {
  const rows = JSON.parse(
    readFileSync(
      new URL('./fixtures/attendance-blocks.json', import.meta.url),
      'utf8'
    )
  )
  const book = utils.book_new()
  utils.book_append_sheet(book, utils.aoa_to_sheet(rows), 'Sheet1')
  const project = createProject(
    write(book, { type: 'buffer', bookType: 'xlsx' }),
    'test.xlsx',
    'attendance'
  )
  return persistAttendance(project, {
    ...project.modules.attendance,
    config: { ...project.modules.attendance.config, month: '2026-10' },
    workbench: defaultWorkspace(true),
    calculated: true,
  })
}
/** 将项目版本、输入与月份打包为保存的并发校验条件。 */
function context(project: Project) {
  return {
    projectId: project.id,
    revision: project.revision,
    inputId: project.modules.attendance.inputId,
    month: project.modules.attendance.config.month,
  }
}
/** 按明细或汇总版本标识读取实际保存的行。 */
function rows(project: Project, kind: 'detailId' | 'summaryId') {
  return versionById(project, project.modules.attendance[kind]!).rows
}

void test('saving a rest review updates only that employee/date and matching monthly summary in one snapshot', /* 一次保存只更新目标员工当天及对应月度汇总。 */ () => {
  const old = setup(),
    state = old.modules.attendance
  const detail = rows(old, 'detailId'),
    target = detail
      .slice(1)
      .find(/* 根据异常说明找到需人工处理的休息日。 */ (row) => String(row[17]).includes('休息日有打卡'))!
  const employee = String(target[0]),
    date = String(target[3])
  const employees = [
    ...new Map(
      detail
        .slice(1)
        .map(/* 以工号为键保存员工身份，用于逐人比对。 */ (row) => [
          String(row[0]),
          {
            id: String(row[0]),
            name: String(row[1]),
            department: String(row[2]),
          },
        ])
    ).values(),
  ]
  const workbench = saveSupplement(
    state.workbench!,
    {
      id: 'review',
      employee,
      date,
      type: '休息日确认',
      start: '00:00',
      end: '23:59:59',
      reason: '已核实休息',
    },
    employees,
    '2026-10'
  )
  const before = structuredClone(old)
  const next = updateAttendanceWorkspace(
    old,
    context(old),
    workbench,
    'records'
  )
  const nextDetail = rows(next, 'detailId')
  detail.slice(1).forEach(/* 逐行检查目标日状态变化及无关明细的稳定性。 */ (row, i) => {
    if (String(row[0]) === employee && row[3] === date) {
      assert.equal(row[12], '待核对')
      assert.equal(nextDetail[i + 1][12], '已计算')
      assert.equal(nextDetail[i + 1][6], row[6])
    } else assert.deepEqual(nextDetail[i + 1], row)
  })
  rows(old, 'summaryId')
    .slice(1, -1)
    .forEach(/* 逐人核对汇总，目标员工按实际处理变化，其他人须一致。 */ (row, i) => {
      const nextRow = rows(next, 'summaryId')[i + 1]
      if (String(row[0]) === employee) {
        assert.equal(nextRow[10], Number(row[10]) - 1)
        assert.deepEqual(nextRow.slice(0, 10), row.slice(0, 10))
      } else assert.deepEqual(nextRow, row)
    })
  assert.notEqual(next.modules.attendance.detailId, state.detailId)
  assert.equal(
    versionById(next, next.modules.attendance.detailId!).parentId,
    state.inputId
  )
  assert.equal(next.modules.attendance.calculated, true)
  assert.deepEqual(structuredClone(old), before)
  const edited = saveSupplement(
    next.modules.attendance.workbench!,
    { ...workbench.supplements[0], reason: '复核原因' },
    employees,
    '2026-10'
  )
  const afterEdit = updateAttendanceWorkspace(
    next,
    context(next),
    edited,
    'records'
  )
  const removed = removeSupplement(
    afterEdit.modules.attendance.workbench!,
    'review',
    '撤销审核'
  )
  const afterDelete = updateAttendanceWorkspace(
    afterEdit,
    context(afterEdit),
    removed,
    'records'
  )
  assert.deepEqual(rows(afterDelete, 'summaryId'), rows(old, 'summaryId'))
  assert.equal(afterDelete.modules.attendance.workbench!.journal.length, 3)
})

void test('symbol saving preserves calculation IDs, numbers, rules and supplements', /* 保存明细符号后，计算身份、数值、规则与补录均应保持。 */ () => {
  const old = setup(),
    state = old.modules.attendance
  const candidate = {
    ...state.workbench!,
    rules: { ...state.workbench!.rules, graceMinutes: 99 },
    symbols: { ...state.workbench!.symbols, 正常: '出' },
  }
  const next = updateAttendanceWorkspace(
    old,
    context(old),
    candidate,
    'symbols'
  )
  assert.equal(next.modules.attendance.calculated, true)
  assert.equal(next.modules.attendance.detailId, state.detailId)
  assert.equal(next.modules.attendance.summaryId, state.summaryId)
  assert.deepEqual(next.versions, old.versions)
  assert.deepEqual(
    next.modules.attendance.workbench!.rules,
    state.workbench!.rules
  )
  assert.equal(next.modules.attendance.workbench!.symbols.正常, '出')
})

void test('stale project revision, input or month rejects before altering any result', /* 项目版本、输入或月份过期时，在更改结果前拒绝提交。 */ () => {
  const old = setup(),
    before = structuredClone(old),
    expected = context(old)
  for (const patch of [
    { projectId: 'other' },
    { revision: old.revision + 1 },
    { inputId: 'other' },
    { month: '2026-11' },
  ]) {
    assert.throws(
      /** 用过期的版本、输入或月份尝试更新，检查原项目受到保护。 */
      () =>
        updateAttendanceWorkspace(
          old,
          { ...expected, ...patch },
          old.modules.attendance.workbench!,
          'records'
        ),
      /已变更/
    )
    assert.deepEqual(structuredClone(old), before)
  }
})

void test('排班草稿只写入当前排班，保留人工登记并撤下旧计算结果', () => {
  const project = setup(), snapshot = project.modules.attendance.workbench!
  const draft = {
    ...snapshot, symbols: {...snapshot.symbols, 正常: '测试'},
    roster: {name: '办公室', plan: {groups: [{by: 'all' as const, value: '', rules: snapshot.rules}], adjustments: []}},
  }
  const saved = updateAttendanceWorkspace(project, context(project), draft, 'roster')
  const state = saved.modules.attendance
  assert.deepEqual(state.workbench, {...snapshot, roster: draft.roster})
  assert.deepEqual(saved.versions, project.versions)
  assert.equal(state.calculated, false)
  assert.equal(state.detailId, undefined)
  assert.equal(state.summaryId, undefined)
  assert.throws(() => updateAttendanceWorkspace(project, {...context(project), revision: -1}, draft, 'roster'), /已变更/)
})
