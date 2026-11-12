import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createProject,
  importModuleFile,
  sourceForVersion,
  moduleVersions,
  bindVersion,
  cleanVersion,
  migrateProject,
} from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { persistAttendance } from '../src/domain/attendance-project.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { validateProject } from '../src/domain/project-validation.ts'
import type { Project, Tool } from '../src/domain/project.ts'
const csv = (text: string) => new TextEncoder().encode(text)
const attendance = csv('工号,日期,上班时间,下班时间\nA,2026-10-01,09:00:23,18:00\n')
const sales = csv('名称,金额\n甲,10\n乙,20\n')

void test('new projects bind only the importing module; every other module stays empty', () => {
  for (const tool of ['attendance', 'cleaning', 'statistics', 'chart'] as Tool[]) {
    const p = createProject(sales, 'same.csv', tool)
    validateProject(p)
    for (const target of Object.keys(p.modules) as Tool[])
      assert.equal(!!p.modules[target].inputId, target === tool)
    assert.deepEqual(sourceForVersion(p, p.modules[tool].inputId).bytes, sales)
  }
})
void test('independent imports preserve other modules, original bytes, shared historical inputs and project identity', () => {
  let p = createProject(attendance, 'attendance.csv', 'attendance')
  const a = structuredClone(p.modules.attendance),
    bytes = p.bytes.slice(),
    first = structuredClone(p.versions)
  p = importModuleFile(p, sales, 'sales.csv', 'cleaning')
  const clean = cleanVersion(p.versions.at(-1)!, { trimColumn: 0, deduplicate: true }, [], '')
  p = {
    ...p,
    versions: [...p.versions, clean],
    modules: { ...p.modules, cleaning: { ...p.modules.cleaning, resultId: clean.id } },
  }
  p = bindVersion(p, 'chart', clean.id)
  const before = structuredClone(p),
    chart = structuredClone(p.modules.chart)
  p = importModuleFile(p, csv('名称,金额\n丙,40'), 'sales.csv', 'cleaning')
  assert.equal(p.id, before.id)
  assert.deepEqual(p.modules.attendance, a)
  assert.deepEqual(p.modules.chart, chart)
  assert.deepEqual(p.modules.statistics, before.modules.statistics)
  assert.deepEqual(p.bytes, bytes)
  assert.deepEqual(p.versions.slice(0, first.length), first)
  assert.equal(p.modules.cleaning.resultId, undefined)
  assert.notEqual(p.modules.cleaning.inputId, chart.inputId)
  assert.equal(sourceForVersion(p, chart.inputId).fileName, 'sales.csv')
  assert.deepEqual(sourceForVersion(p, chart.inputId).bytes, sales)
  assert.equal(moduleVersions(p, 'chart').length, 2)
  assert.equal(moduleVersions(p, 'cleaning').length, 1)
  assert.equal(moduleVersions(p, 'attendance').length, 1)
  assert.equal(p.sources!.length, 3)
  validateProject(p)
  assert.throws(() => importModuleFile(p, csv('broken'), 'bad.unsupported', 'statistics'))
  assert.deepEqual(before.modules.chart, p.modules.chart)
})
void test('multi-file plain and encrypted packages roundtrip all original bytes, empty modules and independent bindings', async () => {
  let p = createProject(attendance, 'attendance.csv', 'attendance')
  p = importModuleFile(p, sales, 'sales.csv', 'cleaning')
  p = importModuleFile(p, csv('类别,金额\n测试,99'), 'summary.csv', 'statistics')
  for (const password of [undefined, 'local-secret']) {
    const packed = await packProject(p, password)
    assert.equal(JSON.parse(packed).format, 'jx-project-v3')
    assert.deepEqual(await unpackProject(packed, password), p)
  }
  await assert.rejects(unpackProject(await packProject(p, 'local-secret'), 'wrong'), /密码错误/)
})
void test('old v2 shared bindings migrate without losing old results; replacement isolates only its target', async () => {
  let base = createProject(attendance, 'old.csv', 'attendance')
  base = persistAttendance(base, {
    ...base.modules.attendance,
    config: { ...base.modules.attendance.config, month: '2026-10' },
    workbench: defaultWorkspace(false),
    calculated: true,
  })
  for (const tool of ['cleaning', 'statistics', 'chart'] as Tool[])
    base = bindVersion(base, tool, base.versions[0].id)
  const { sources: _sources, ...old } = base
  const legacy: Project = {
    ...old,
    version: 2,
    versions: old.versions.map((data) => {
      const copy = { ...data }
      delete copy.sourceId
      return copy
    }),
    modules: {
      ...old.modules,
      chart: { inputId: old.modules.attendance.inputId, config: { group: '', amount: '' } },
    },
  }
  void _sources
  validateProject(legacy)
  const restored = await unpackProject(await packProject(legacy))
  const migrated = migrateProject(restored)
  assert.equal(migrated.version, 3)
  assert.deepEqual(migrated.modules, legacy.modules)
  assert.deepEqual(
    migrated.versions.map((data) => data.rows),
    legacy.versions.map((data) => data.rows)
  )
  const next = importModuleFile(migrated, sales, 'sales.csv', 'chart')
  assert.deepEqual(next.modules.attendance, legacy.modules.attendance)
  assert.equal(sourceForVersion(next, next.modules.attendance.inputId).fileName, 'old.csv')
  assert.equal(sourceForVersion(next, next.modules.chart.inputId).fileName, 'sales.csv')
  validateProject(next)
})
void test('missing file references, duplicate source IDs, false empty-module results and mismatched envelope are rejected', async () => {
  const p = createProject(sales, 'sales.csv', 'cleaning')
  const missing = structuredClone(p)
  missing.versions[0].sourceId = 'missing'
  assert.throws(() => validateProject(missing), /原始文件引用/)
  const duplicate = structuredClone(p)
  duplicate.sources!.push(duplicate.sources![0])
  assert.throws(() => validateProject(duplicate), /文件清单/)
  const empty = structuredClone(p)
  empty.modules.attendance.calculated = true
  assert.throws(() => validateProject(empty), /未导入/)
  const envelope = JSON.parse(await packProject(p))
  envelope.format = 'jx-project-v2'
  await assert.rejects(unpackProject(JSON.stringify(envelope)), /版本不匹配/)
})
