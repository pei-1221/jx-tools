import assert from 'node:assert/strict'
import test from 'node:test'
import { createProject, bindVersion, cleaningWorksheetVersions, manualCorrectionVersion, resultVersion } from '../src/domain/project.ts'
import type { DataVersion, Project } from '../src/domain/project.ts'
import { validateProject } from '../src/domain/project-validation.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'
import { executeCleaningPlan, saveCleaningPlan } from '../src/cleaning/project-actions.ts'
import { planCleaningRollback } from '../src/cleaning/rollback.ts'
import { cleaningVersionHistory } from '../src/cleaning/version-history.ts'
import type { CleaningStep } from '../src/cleaning/types.ts'

const trim: CleaningStep = { id: 'trim', operation: 'trim', columns: [0] }
const deduplicate: CleaningStep = { id: 'deduplicate', operation: 'deduplicate', columns: [0] }
const upper: CleaningStep = { id: 'upper', operation: 'upper', columns: [0] }

/** 用两个工作表生成独立项目，核对回退影响范围。 */
function fixture() {
  return createProject(exportTables([
    { name: '工作表甲', rows: [['名称'], [' a '], ['a'], ['b']] },
    { name: '工作表乙', rows: [['名称'], [' e ']] },
  ]), '样例.xlsx', 'cleaning')
}

/** 以当前绑定输入执行清洗并保存派生版本。 */
function execute(project: Project, steps: CleaningStep[]) {
  const id = project.modules.cleaning.inputId
  return executeCleaningPlan(saveCleaningPlan(project, id, steps), id, steps, project.modules.cleaning.pipeline)
}

void test('rollback removes only later cleaning versions on the selected sheet and replays from its original input', /* 回退仅移除目标工作表后续版本，从原始输入重放。 */ () => {
  const initial = fixture()
  const [a, b] = initial.versions
  let project = execute(initial, [trim])
  const first = project.versions.at(-1)!
  project = execute(bindVersion(project, 'cleaning', first.id), [deduplicate])
  const selected = project.versions.at(-1)!
  project = execute(bindVersion(project, 'cleaning', b.id), [trim])
  const other = project.versions.at(-1)!
  project = execute(bindVersion(project, 'cleaning', selected.id), [upper])
  const discarded = project.versions.at(-1)!
  const plan = planCleaningRollback(project, selected.id)
  assert.equal(plan.targetLabel, 'V3')
  assert.deepEqual(plan.removedLabels, ['V4'])
  assert.equal(plan.next.modules.cleaning.inputId, a.id)
  assert.equal(plan.next.modules.cleaning.replayVersionId, selected.id)
  assert.deepEqual(plan.next.modules.cleaning.pipeline, [trim, deduplicate])
  assert.ok(project.versions.includes(discarded))
  assert.ok(plan.next.versions.includes(other))
  assert.equal(plan.next.versions.includes(discarded), false)
  validateProject(plan.next)

  const replayed = execute(plan.next, [deduplicate, trim, upper])
  assert.deepEqual(replayed.versions.at(-1)!.rows, [['名称'], ['A'], ['A'], ['B']])
  assert.equal(cleaningWorksheetVersions(replayed.versions, a.sheetName).length, 4)
  assert.equal(cleaningWorksheetVersions(replayed.versions, b.sheetName).length, 2)
  assert.equal(replayed.modules.cleaning.replayVersionId, undefined)
  validateProject(replayed)

  const appended = execute(plan.next, [trim, deduplicate, upper])
  const worksheet = cleaningWorksheetVersions(appended.versions, a.sheetName)
  const latest = cleaningVersionHistory(worksheet.map(/* 给回放中的每一版附上原批次序号。 */ (data, index) => ({ data, number: index + 1 }))).at(-1)!
  assert.equal(latest.label, '已执行 1 个步骤')
  assert.deepEqual(latest.stepVersions, [2, 3, 4])
})

void test('rollback blocks active module references and saved derived outputs', /* 已有模块使用或保存派生结果时禁止回退。 */ () => {
  const initial = fixture()
  const project = execute(execute(initial, [trim]), [trim, upper])
  const [source] = project.versions
  const latest = project.versions.at(-1)!
  const bound = bindVersion(project, 'statistics', latest.id)
  assert.throws(/* 有活动绑定或保存依赖的版本不能被回退删除。 */ () => planCleaningRollback(bound, source.id), /统计正在使用 V3/)
  const historical = resultVersion(latest, 'chart', [['名称'], ['汇总']], 'chart', {}, '样例')
  const dependent = { ...project, versions: [...project.versions, historical] }
  assert.throws(/* 有活动绑定或保存依赖的版本不能被回退删除。 */ () => planCleaningRollback(dependent, source.id), /图表结果.*引用了 V3/)
})

void test('manual corrections use the original source row and block changed originals until rechecked', /* 手工更正定位原行，原值发生变化须重新核对。 */ () => {
  const project = execute(fixture(), [trim, deduplicate])
  const prior = project.versions.at(-1)!
  const target = manualCorrectionVersion(prior, [{ row: 2, column: 0, value: '' }], '清空')
  const withManual = { ...project, versions: [...project.versions, target] }
  const future = execute(bindVersion(withManual, 'cleaning', target.id), [upper])
  const { next } = planCleaningRollback(future, target.id)
  const [first, second, manual] = next.modules.cleaning.pipeline!
  assert.equal(manual.corrections?.[0].inputRow, 3)
  assert.deepEqual(execute(next, [first, second, manual]).versions.at(-1)!.rows, target.rows)
  const removeLast: CleaningStep = { ...deduplicate, id: 'keep-last', keep: 'last' }
  const normalizeFirst: CleaningStep = { ...upper, id: 'normalize-before-manual' }
  assert.throws(/* 原始值已经变化时不能复用尚未复核的手工更正。 */ () => execute(next, [first, removeLast, normalizeFirst, manual]), /人工修正原值或所在行已变化/)
  const rechecked: CleaningStep = {
    ...manual,
    corrections: manual.corrections!.map(/* 模拟更正依据中的原值变化。 */ (correction) => ({ ...correction, original: 'B' })),
  }
  assert.deepEqual(execute(next, [first, removeLast, normalizeFirst, rechecked]).versions.at(-1)!.rows,
    [['名称'], ['A'], ['']])
  validateProject(next)
})

void test('unsupported legacy configurations stop the rollback before deletion', /* 旧配置不受支持时，在删除前停止回退。 */ () => {
  const initial = fixture()
  const source = initial.versions[0]
  const legacy: DataVersion = { ...resultVersion(source, 'cleaning', source.rows, 'cleaning', {}, '旧规则'), sourceRows: source.sourceRows }
  const withLegacy = { ...initial, versions: [...initial.versions, legacy] }
  const future = execute(bindVersion(withLegacy, 'cleaning', legacy.id), [trim])
  assert.throws(/* 验证不能在未知旧配置上继续回退。 */ () => planCleaningRollback(future, legacy.id), /无法安全恢复/)
  assert.equal(future.versions.length, 4)
})
