import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource, AttendanceWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { dayCountHeaders, countDay } from '../src/domain/attendance-workbench/day-counts.ts'
import { changePunchSelection } from '../src/domain/attendance-workbench/punch-selection.ts'
import { validateWorkspace } from '../src/domain/attendance-workbench/rules.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import { saveSupplement } from '../src/domain/attendance-workbench/records.ts'
import { createProject, versionById } from '../src/domain/project.ts'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
import { readAttendanceSource } from '../src/domain/attendance-workbench/source.ts'
import { persistAttendance, updateAttendanceWorkspace, upgradeAttendancePolicy } from '../src/domain/attendance-project.ts'
import { upgradeReviewState } from '../src/domain/review-state.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'

const month = '2026-11', date = '2026-11-30'
const source: AttendanceSource = {
  layout: 'mapped', employees: [{ id: '1', name: '合成甲', department: '测试' }, { id: '2', name: '合成乙', department: '测试' }],
  issues: [], occupiedCells: 2,
  punches: ['08:12', '11:00'].map(/* 把各时刻换算为当日秒数，附上员工、日期和唯一源卡标识。 */ (t, i) => ({ id: 'p' + i, employee: '1', date,
    seconds: seconds(t), cell: 'A' + (i + 1), raw: t })),
}
/** 建立指定打卡模式及部分休息区间的选卡场景。 */
function setup(four = false, start = '11:00') {
  const w = defaultWorkspace(four)
  w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
  if (four) w.rules.points[2].scheduled = '13:00'
  return saveSupplement(w, { id: 'r', employee: '1', date, type: '休息日确认', start, end: '18:00', reason: '单位安排提前休息', confirmSchedule: true }, source.employees, month)
}
/** 使用指定工作区与数据源，取得选卡后的目标日。 */
function day(w: AttendanceWorkspace, s = source) {
  return calculateWorkbench(s, month, w).find(/* 按员工和日期抽取目标行，避免把其他人的同日记录计入结果。 */ (d) => d.employee === '1' && d.date === date)!
}

for (const priorPolicy of ['attendance-v8-confirmed-half-days', 'attendance-v9-daily-punch', 'attendance-v10-report-hierarchy']) void test(`opening ${priorPolicy} recalculates reports once and preserves history`, /* 打开旧策略的结果只重算一次，并保留原有历史。 */ async () => {
  const bytes = new TextEncoder().encode('姓名,日期,时间\n合成甲,2026-11-30,08:12\n合成甲,2026-11-30,11:00')
  const project = await upgradeReviewState(createProject(bytes, '合成.csv', 'attendance'), false)
  const state = project.modules.attendance
  const mapping = { ...state.config.mapping, employee: 0, date: 1, stamp: 2 }
  const s = readAttendanceSource(versionById(project, state.inputId), month, mapping)
  const w = defaultWorkspace(false)
  w.rules.lunch = { enabled: true, start: '12:00', end: '13:00' }
  w.rules.points[3].from = '10:00'
  w.rules.points[3].to = '20:00'
  const workbench = saveSupplement(w, { id: 'rest', employee: s.employees[0].id, date,
    type: '休息日确认', start: '11:00', end: '18:00', reason: '批准休息', confirmSchedule: true }, s.employees, month)
  const old = persistAttendance(project, { ...state, config: { ...state.config, month, mapping }, workbench, calculated: true })
  old.modules.attendance.calculationPolicy = priorPolicy
  const snapshot = structuredClone(old)
  const upgraded = upgradeAttendancePolicy(old)
  assert.notEqual(upgraded, old, 'stored reports must be regenerated under the current report policy')
  assert.notEqual(upgraded.modules.attendance.detailId, old.modules.attendance.detailId)
  assert.notEqual(upgraded.modules.attendance.summaryId, old.modules.attendance.summaryId)
  assert.deepEqual(upgraded.versions.slice(0, old.versions.length), old.versions)
  assert.deepEqual(upgraded.bytes, old.bytes)
  assert.deepEqual(upgraded.modules.attendance.workbench, workbench)
  assert.deepEqual(old, snapshot)
  assert.equal(upgradeAttendancePolicy(upgraded), upgraded, 'migration must be idempotent')
})

void test('two/four punches: select real 11:00 departure; partial approved rest counts .5 attendance, .5 rest and actual two hours', /* 两卡和四卡均可选真实十一点离岗，半休半勤按实计两小时。 */ () => {
  for (const four of [false, true]) {
    const w = setup(four), snapshot = structuredClone({ w, source }), node = four ? 1 : 3
    assert.equal(countDay(day(w), w)[dayCountHeaders.indexOf('待确认半天数')], 1)
    const next = changePunchSelection(source, month, w, '1', date, node, 'p1', '核实11点下班')
    const d = day(next)
    assert.equal(d.selected[node]?.id, 'p1')
    assert.equal(d.workedSeconds, 7200)
    assert.equal(d.recognizedSeconds, 7200)
    assert.equal(d.earlySeconds, 0)
    assert.equal(d.pending, false)
    assert.equal(countDay(d, next)[1], .5)
    assert.equal(countDay(d, next)[dayCountHeaders.indexOf('休息天数')], .5)
    assert.equal(countDay(d, next)[dayCountHeaders.indexOf('待确认半天数')], 0)
    assert.deepEqual(next.rules, w.rules)
    assert.deepEqual({ w, source }, snapshot)
    assert.deepEqual(calculateWorkbench(source, month, next).filter(/* 保留原员工日期以外的记录，核对操作对其他记录的影响。 */ (x) => x.employee !== '1' || x.date !== date),
      calculateWorkbench(source, month, w).filter(/* 保留原员工日期以外的记录，核对操作对其他记录的影响。 */ (x) => x.employee !== '1' || x.date !== date))
    assert.equal(next.punchAudit?.[0].before, null)
    assert.equal(next.punchAudit?.[0].after?.seconds, seconds('11:00'))
    const restored = changePunchSelection(source, month, next, '1', date, node, null, '恢复规则取卡')
    assert.deepEqual(day(restored), day(w))
    assert.equal(restored.punchAudit?.length, 2)
    assert.equal(restored.punchAudit?.[1].action, '恢复自动')
  }
})

void test('13:00-only rest does not excuse 11:00 departure; selected actual card retains early departure', /* 十三点起休息不能豁免十一点提前离岗。 */ () => {
  const w = setup(false, '13:00')
  const next = changePunchSelection(source, month, w, '1', date, 3, 'p1', '核实真实打卡')
  assert.equal(day(next).workedSeconds, 7200)
  assert.equal(day(next).earlySeconds, 3600)
  assert.ok(day(next).statuses.includes('早退'))
})

void test('reject foreign cards, wrong dates/nodes, reused pairs, empty reason and rest-only slots', /* 拒绝跨员工、日期或节点的卡，另查重复配对、空理由及全休时段。 */ () => {
  const w = setup()
  assert.throws(/* 拒绝不存在于源数据的打卡标识。 */ () => changePunchSelection(source, month, w, '1', date, 3, 'absent', '核实'), /真实打卡/)
  assert.throws(/* 拒绝将一名员工的打卡借给另一名员工。 */ () => changePunchSelection(source, month, w, '2', date, 3, 'p1', '核实'), /真实打卡/)
  assert.throws(/* 拒绝给当前打卡模式不支持的节点选卡。 */ () => changePunchSelection(source, month, w, '1', date, 1, 'p1', '核实'), /卡点无效/)
  assert.throws(/* 检查同张卡不能在互斥节点重复使用。 */ () => changePunchSelection(source, month, w, '1', date, 3, 'p0', '核实'), /顺序/)
  assert.throws(/* 人工选卡未填写实质性依据时拒绝保存。 */ () => changePunchSelection(source, month, w, '1', date, 3, 'p1', ' '), /依据/)
  assert.throws(/* 对已确认休息时段人工选卡应报错。 */ () => changePunchSelection(source, month, setup(true), '1', date, 3, 'p1', '核实'), /无需出勤/)
})

void test('source edits, deleted supplement punch or changed mode mark manual choices stale without silently reusing them', /* 来源、补卡或打卡模式改变后，旧手动选卡必须提示失效。 */ () => {
  const next = changePunchSelection(source, month, setup(), '1', date, 3, 'p1', '核实')
  const changedSource = structuredClone(source)
  changedSource.punches[1].seconds++
  const result = day(next, changedSource)
  assert.ok(result.pending)
  assert.ok(result.issues.some(/* 查找人工选卡所依赖证据已变化的提示。 */ (x) => x.includes('手工取卡依据已变更')))
  assert.equal(result.workedSeconds, 0)
  const changedMode = structuredClone(next)
  changedMode.rules.mode = 'four'
  assert.ok(day(changedMode).pending)
  const four = changePunchSelection(source, month, setup(true), '1', date, 1, 'p1', '核实')
  four.rules.mode = 'two'
  assert.ok(day(four).pending)
  const reset = changePunchSelection(source, month, four, '1', date, 3, null, '切换班次后恢复自动')
  assert.equal(reset.punchOverrides?.length, 0)
  assert.ok(!day(reset).issues.some(/* 查找人工选卡所依赖证据已变化的提示。 */ (x) => x.includes('手工取卡依据已变更')))
})

void test('validated JSON round trip retains choices and audit; malformed records are rejected', /* 合法选卡及审计记录经序列化仍可还原，畸形记录须拒绝。 */ () => {
  const next = changePunchSelection(source, month, setup(), '1', date, 3, 'p1', '核实')
  const copy: AttendanceWorkspace = JSON.parse(JSON.stringify(next))
  validateWorkspace(copy)
  assert.deepEqual(day(copy), day(next))
  const bad = structuredClone(copy)
  bad.punchOverrides![0].punch.employee = '2'
  assert.throws(/* 提交结构异常的工作区，检查读入校验。 */ () => validateWorkspace(bad), /来源/)
  const duplicate = structuredClone(copy)
  duplicate.punchOverrides!.push(duplicate.punchOverrides![0])
  assert.throws(/* 重复人工选卡记录不能通过工作区校验。 */ () => validateWorkspace(duplicate), /重复/)
})

void test('atomic project save and plain/encrypted V4 backups retain chosen nodes, audit and source bytes; stale save is rejected', /* 原子保存和两类备份都须保留选卡、审计、源字节，过期保存须拒绝。 */ async () => {
  const bytes = exportWorksheet([['工号', '1', '姓名', '合成甲', '部门', '测试'], [30], ['08:12 11:00']], '打卡')
  const project = await upgradeReviewState(createProject(bytes, '合成.xlsx', 'attendance'), false)
  const old = persistAttendance(project, { ...project.modules.attendance,
    config: { ...project.modules.attendance.config, month }, calculated: true, workbench: setup() })
  const state = old.modules.attendance
  const s = readAttendanceSource(versionById(old, state.inputId), month, state.config.mapping)
  const card = s.punches.find(/* 找到十一点离岗的真实源卡。 */ (p) => p.seconds === seconds('11:00'))!
  const nextWorkspace = changePunchSelection(s, month, state.workbench!, '1', date, 3, card.id, '实际批准11点下班')
  const context = { projectId: old.id, revision: old.revision, inputId: state.inputId, month }
  const saved = updateAttendanceWorkspace(old, context, nextWorkspace, 'records')
  assert.equal(saved.modules.attendance.workbench?.punchOverrides?.length, 1)
  assert.equal(saved.modules.attendance.workbench?.punchAudit?.length, 1)
  assert.notEqual(saved.modules.attendance.detailId, state.detailId)
  assert.equal(old.modules.attendance.workbench?.punchOverrides, undefined)
  assert.throws(/* 使用已变化的项目修订号，验证保存拒绝旧状态。 */ () => updateAttendanceWorkspace(old, { ...context, revision: context.revision + 1 }, nextWorkspace, 'records'), /已变更/)
  for (const password of [undefined, 'test-punch-backup']) {
    const restored = await unpackProject(await packProject(saved, password), password)
    assert.equal(restored.version, 4)
    assert.deepEqual(restored.bytes, bytes)
    assert.deepEqual(restored.modules.attendance.workbench, nextWorkspace)
    assert.equal(day(restored.modules.attendance.workbench!, s).workedSeconds, 7200)
  }
})
