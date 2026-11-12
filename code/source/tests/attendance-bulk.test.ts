import test from 'node:test'
import assert from 'node:assert/strict'
import { read, write } from 'xlsx'
import {
  bulkTemplate,
  inspectBulk,
  applyBulk,
  bulkErrorTables,
} from '../src/domain/attendance-bulk.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource } from '../src/domain/attendance-workbench/types.ts'
const binding = { projectId: 'project', inputId: 'version', month: '2026-10' }
const source: AttendanceSource = {
  layout: 'blocks',
  employees: [
    { id: '001', name: '甲', department: 'A' },
    { id: '002', name: '乙', department: 'B' },
  ],
  punches: [],
  issues: [],
  occupiedCells: 0,
}
const row = (
  id = '001',
  type = '年假',
  start = '09:00',
  end = '12:00',
  date = '2026-10-12',
  reason = '已核实'
) => [id, id === '001' ? '甲' : '乙', date, type, start, end, reason]
async function file(
  rows: ReturnType<typeof row>[],
  w = defaultWorkspace(true)
) {
  const tables = await bulkTemplate(binding, source, [], w)
  tables[1].rows = [...tables[1].rows.slice(0, 10), ...rows.map((r) => [...r.slice(0, 3), '', '', ...r.slice(3)])]
  return exportTables(tables)
}
const inspect = async (
  rows: ReturnType<typeof row>[],
  w = defaultWorkspace(true)
) => inspectBulk(await file(rows, w), 'template.xlsx', binding, source, w)
void test('valid additions are previewed without mutation and saved only by explicit apply', async () => {
  const w = defaultWorkspace(true),
    before = structuredClone(w),
    p = await inspect([row()], w)
  assert.equal(p.rows[0].status, '通过')
  assert.deepEqual(w, before)
  const next = applyBulk(p, w, source, false)
  assert.equal(next.supplements.length, 1)
  assert.equal(next.journal.length, 1)
  assert.equal(next.supplements[0].employee, '001')
  assert.deepEqual(w, before)
})
void test('overlap inside template marks both participants irrespective of their order; valid employee remains isolated', async () => {
  for (const rows of [
    [row(), row('001', '因公外出', '10:00', '11:00'), row('002')],
    [row('001', '因公外出', '10:00', '11:00'), row(), row('002')],
  ]) {
    const w = defaultWorkspace(true),
      p = await inspect(rows, w)
    assert.deepEqual(
      p.rows.map((r) => r.status),
      ['错误', '错误', '通过']
    )
    assert.match(p.rows[0].errors.join(), /第12行/)
    assert.match(p.rows[1].errors.join(), /第11行/)
    assert.throws(() => applyBulk(p, w, source, false), /存在错误/)
    const next = applyBulk(p, w, source, true)
    assert.equal(next.supplements.length, 1)
    assert.equal(next.supplements[0].employee, '002')
  }
})
void test('conflict with existing notes describes the exact existing type and time', async () => {
  const w = defaultWorkspace(true)
  w.supplements = [
    {
      id: 'old',
      employee: '001',
      date: '2026-10-12',
      type: '外出',
      start: '10:00',
      end: '11:00',
      reason: '原外出',
    },
  ]
  const p = await inspect([row()], w)
  assert.equal(p.rows[0].status, '错误')
  assert.match(p.rows[0].errors.join(), /已有记录 因公外出 10:00—11:00/)
  assert.equal(w.supplements.length, 1)
})
void test('identical fact duplicates are skipped despite time formatting/reason differences; repeat import is idempotent', async () => {
  const w = defaultWorkspace(true),
    p = await inspect(
      [
        row('001', '补卡', '9:00', '9:00'),
        row('001', '补卡', '09:00:00', '09:00:00', '2026-10-12', '不同说明'),
      ],
      w
    )
  assert.deepEqual(
    p.rows.map((r) => r.status),
    ['通过', '重复']
  )
  const next = applyBulk(p, w, source, false)
  const repeated = await inspect([row('001', '补卡', '09:00', '09:00')], next)
  assert.equal(repeated.rows[0].status, '重复')
  assert.throws(() => applyBulk(repeated, next, source, false), /没有可新增/)
})
void test('invalid employees, names, months, missing reasons and time sequence are row errors', async () => {
  const named = row()
  named[1] = '同名错误'
  const p = await inspect([
    row('999'),
    named,
    row('001', '年假', '09:00', '12:00', '2026-11-01'),
    row('001', '年假', '09:00', '12:00', '2026-10-12', ''),
    row('001', '补卡', '09:00', '10:00'),
  ])
  assert.ok(p.rows.every((r) => r.status === '错误'))
  assert.match(p.rows[0].errors.join(), /工号不存在/)
  assert.match(p.rows[1].errors.join(), /姓名与工号/)
})
void test('adjacent leave intervals do not overlap and distinct punch points are allowed', async () => {
  const p = await inspect([
    row('001', '年假', '09:00', '10:00'),
    row('001', '事假', '10:00', '11:00'),
    row('002', '补卡', '09:00', '09:00'),
    row('002', '补卡', '12:00', '12:00'),
  ])
  assert.ok(p.rows.every((r) => r.status === '通过'))
})
void test('wrong project/version/month/rules and unrecognized sheets block whole-file reading', async () => {
  const w = defaultWorkspace(true),
    bytes = await file([row()], w)
  for (const b of [
    { ...binding, projectId: 'other' },
    { ...binding, inputId: 'other' },
    { ...binding, month: '2026-11' },
  ])
    await assert.rejects(
      () => inspectBulk(bytes, 't.xlsx', b, source, w),
      /不匹配/
    )
  const changed = structuredClone(w)
  changed.rules.gapMinutes = 11
  await assert.rejects(
    () => inspectBulk(bytes, 't.xlsx', binding, source, changed),
    /不匹配/
  )
  await assert.rejects(
    () =>
      inspectBulk(
        exportTables([{ name: '普通表', rows: [row()] }]),
        't.xlsx',
        binding,
        source,
        w
      ),
    /找不到/
  )
})
void test('preview becomes stale after data or rule changes and cannot overwrite them', async () => {
  const w = defaultWorkspace(true),
    p = await inspect([row()], w),
    changed = structuredClone(w)
  changed.rules.graceMinutes = 1
  assert.throws(() => applyBulk(p, changed, source, true), /已变化/)
})
void test('prefilled untouched targets are skipped; error download preserves source row details and reparsable correction template', async () => {
  const untouched = row()
  untouched.splice(3, 4, '', '', '', '')
  const w = defaultWorkspace(true),
    p = await inspect([row('999'), untouched], w)
  assert.deepEqual(
    p.rows.map((r) => r.status),
    ['错误', '跳过']
  )
  assert.equal(p.rows[0].row, 11)
  const tables = bulkErrorTables(p)
  assert.equal(tables[0].rows[1][0], 11)
  const fixed = tables[1].rows[10]
  fixed[0] = '001'
  fixed[1] = '甲'
  const again = await inspectBulk(
    exportTables(tables),
    'fixed.xlsx',
    binding,
    source,
    w
  )
  assert.equal(again.rows[0].status, '通过')
})
void test('Excel date/time numeric cells in 1904 system preserve dates and seconds, including error correction exports', async () => {
  const w = defaultWorkspace(true),
    tables = await bulkTemplate(binding, source, [], w),
    serial = (Date.UTC(2026, 9, 12) - Date.UTC(1904, 0, 1)) / 86400000
  tables[1].rows.push([
    '001',
    '甲',
    serial,
    '',
    '',
    '错误类型',
    32401 / 86400,
    43200 / 86400,
    '核实',
  ])
  // Remove the empty sample row to give a stable first data row.
  tables[1].rows.splice(10, 1)
  const book = read(exportTables(tables), { type: 'array' })
  book.Workbook = { WBProps: { date1904: true } }
  const p = await inspectBulk(
    new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' })),
    't.xlsx',
    binding,
    source,
    w
  )
  assert.equal(p.rows[0].raw[2], '2026-10-12')
  assert.equal(p.rows[0].raw[6], '09:00:01')
  assert.equal(p.rows[0].status, '错误')
  const fix = bulkErrorTables(p)
  fix[1].rows[10][5] = '年假'
  const corrected = await inspectBulk(
    exportTables(fix),
    'c.xlsx',
    binding,
    source,
    w
  )
  assert.equal(corrected.rows[0].note!.date, '2026-10-12')
  assert.equal(corrected.rows[0].note!.start, '09:00:01')
})
void test('formula cells are rejected instead of trusting cached values', async () => {
  const w = defaultWorkspace(true),
    book = read(await file([row()], w), { type: 'array' })
  book.Sheets['补充模板']['G11'] = { t: 's', v: '09:00', f: '"09:00"' }
  const p = await inspectBulk(
    new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' })),
    't.xlsx',
    binding,
    source,
    w
  )
  assert.equal(p.rows[0].status, '错误')
  assert.match(p.rows[0].errors.join(), /G11含公式/)
})

void test('punches already present in original data are duplicates with explicit provenance', async () => {
  const w = defaultWorkspace(true),
    s = {
      ...source,
      punches: [
        {
          id: 'raw',
          employee: '001',
          date: '2026-10-12',
          seconds: 32400,
          cell: 'D12',
          raw: '09:00',
        },
      ],
    }
  const p = await inspectBulk(
    await file([row('001', '补卡', '09:00', '09:00')], w),
    't.xlsx',
    binding,
    s,
    w
  )
  assert.equal(p.rows[0].status, '重复')
  assert.match(p.rows[0].errors.join(), /原始打卡.*D12/)
})

void test('2000 limit applies to filled actions, not prefilled blank targets, and Excel row numbers remain exact', async () => {
  const blank = row()
  blank.splice(3, 4, '', '', '', '')
  const rows = [...Array.from({ length: 2001 }, () => [...blank]), row()]
  const p = await inspect(rows)
  assert.equal(p.rows.at(-1)!.row, 2012)
  assert.equal(p.rows.at(-1)!.status, '通过')
  await assert.rejects(
    () => inspect(Array.from({ length: 2001 }, () => row())),
    /最多2000/
  )
})
