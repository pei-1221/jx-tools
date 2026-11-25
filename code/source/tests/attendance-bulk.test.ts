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
/** 生成一行可覆盖姓名、时段、日期与依据的批量登记数据。 */
const row = (
  id = '001',
  type = '年假',
  start = '09:00',
  end = '12:00',
  date = '2026-10-12',
  reason = '已核实'
) => [id, id === '001' ? '甲' : '乙', date, type, start, end, reason]
/** 将填入的登记行写入实际模板，得到可交给导入器的工作簿。 */
async function file(
  rows: ReturnType<typeof row>[],
  w = defaultWorkspace(true)
) {
  const tables = await bulkTemplate(binding, source, [], w)
  tables[1].rows = [...tables[1].rows.slice(0, 10), ...rows.map(/* 在操作字段前补齐两列只读参考值。 */ (r) => [...r.slice(0, 3), '', '', ...r.slice(3)])]
  return exportTables(tables)
}
/** 用实际工作簿执行批量预览并返回逐行诊断。 */
const inspect = async (
  rows: ReturnType<typeof row>[],
  w = defaultWorkspace(true)
) => inspectBulk(await file(rows, w), 'template.xlsx', binding, source, w)
void test('valid additions are previewed without mutation and saved only by explicit apply', /* 预览新增记录不改原数据，只有确认应用才保存。 */ async () => {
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
void test('overlap inside template marks both participants irrespective of their order; valid employee remains isolated', /* 互相重叠的两行均须报错，交换顺序不影响其他员工。 */ async () => {
  for (const rows of [
    [row(), row('001', '因公外出', '10:00', '11:00'), row('002')],
    [row('001', '因公外出', '10:00', '11:00'), row(), row('002')],
  ]) {
    const w = defaultWorkspace(true),
      p = await inspect(rows, w)
    assert.deepEqual(
      p.rows.map(/* 提取每行预览状态，按原行顺序核对通过、重复和错误。 */ (r) => r.status),
      ['错误', '错误', '通过']
    )
    assert.match(p.rows[0].errors.join(), /第12行/)
    assert.match(p.rows[1].errors.join(), /第11行/)
    assert.throws(/* 含错误行时禁止直接保存整份预览。 */ () => applyBulk(p, w, source, false), /存在错误/)
    const next = applyBulk(p, w, source, true)
    assert.equal(next.supplements.length, 1)
    assert.equal(next.supplements[0].employee, '002')
  }
})
void test('conflict with existing notes describes the exact existing type and time', /* 与现有补录冲突时，提示应定位到原记录类型和时段。 */ async () => {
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
void test('identical fact duplicates are skipped despite time formatting/reason differences; repeat import is idempotent', /* 时间显示或原因文本不同仍按相同事实去重，重复导入应幂等。 */ async () => {
  const w = defaultWorkspace(true),
    p = await inspect(
      [
        row('001', '补卡', '9:00', '9:00'),
        row('001', '补卡', '09:00:00', '09:00:00', '2026-10-12', '不同说明'),
      ],
      w
    )
  assert.deepEqual(
    p.rows.map(/* 提取每行预览状态，按原行顺序核对通过、重复和错误。 */ (r) => r.status),
    ['通过', '重复']
  )
  const next = applyBulk(p, w, source, false)
  const repeated = await inspect([row('001', '补卡', '09:00', '09:00')], next)
  assert.equal(repeated.rows[0].status, '重复')
  assert.throws(/* 已处理的预览不得再次应用到更新后的状态。 */ () => applyBulk(repeated, next, source, false), /没有可新增/)
})
void test('invalid employees, names, months, missing reasons and time sequence are row errors', /* 工号、姓名、月份、理由及起止时间错误应定位到具体行。 */ async () => {
  const named = row()
  named[1] = '同名错误'
  const p = await inspect([
    row('999'),
    named,
    row('001', '年假', '09:00', '12:00', '2026-11-01'),
    row('001', '年假', '09:00', '12:00', '2026-10-12', ''),
    row('001', '补卡', '09:00', '10:00'),
  ])
  assert.ok(p.rows.every(/* 确认当前样例中的每条登记都标为错误。 */ (r) => r.status === '错误'))
  assert.match(p.rows[0].errors.join(), /工号不存在/)
  assert.match(p.rows[1].errors.join(), /姓名与工号/)
})
void test('adjacent leave intervals do not overlap and distinct punch points are allowed', /* 相邻请假时段不重叠，相异补卡时点允许并存。 */ async () => {
  const p = await inspect([
    row('001', '年假', '09:00', '10:00'),
    row('001', '事假', '10:00', '11:00'),
    row('002', '补卡', '09:00', '09:00'),
    row('002', '补卡', '12:00', '12:00'),
  ])
  assert.ok(p.rows.every(/* 确认每条有效登记都通过预览。 */ (r) => r.status === '通过'))
})
void test('wrong project/version/month/rules and unrecognized sheets block whole-file reading', /* 校验整份模板的项目、版本、月份、规则和工作表身份。 */ async () => {
  const w = defaultWorkspace(true),
    bytes = await file([row()], w)
  for (const b of [
    { ...binding, projectId: 'other' },
    { ...binding, inputId: 'other' },
    { ...binding, month: '2026-11' },
  ])
    await assert.rejects(
      /** 验证项目、版本或月份与模板绑定不一致时拒绝导入。 */
      () => inspectBulk(bytes, 't.xlsx', b, source, w),
      /不匹配/
    )
  const changed = structuredClone(w)
  changed.rules.gapMinutes = 11
  await assert.rejects(
    /** 规则快照改变后，旧模板须无法通过校验。 */
    () => inspectBulk(bytes, 't.xlsx', binding, source, changed),
    /不匹配/
  )
  await assert.rejects(
    /** 普通工作表不能充当补录模板。 */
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
void test('preview becomes stale after data or rule changes and cannot overwrite them', /* 生成预览后若原数据或规则改变，应拒绝用旧预览覆盖。 */ async () => {
  const w = defaultWorkspace(true),
    p = await inspect([row()], w),
    changed = structuredClone(w)
  changed.rules.graceMinutes = 1
  assert.throws(/* 预览所依赖的工作区已变化时禁止覆盖保存。 */ () => applyBulk(p, changed, source, true), /已变化/)
})
void test('prefilled untouched targets are skipped; error download preserves source row details and reparsable correction template', /* 忽略未填操作的预置行，错误导出保留源行并可修正重导。 */ async () => {
  const untouched = row()
  untouched.splice(3, 4, '', '', '', '')
  const w = defaultWorkspace(true),
    p = await inspect([row('999'), untouched], w)
  assert.deepEqual(
    p.rows.map(/* 提取每行预览状态，按原行顺序核对通过、重复和错误。 */ (r) => r.status),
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
void test('Excel date/time numeric cells in 1904 system preserve dates and seconds, including error correction exports', /* 使用 1904 日期系统测试数值日期和秒数，经错误导出后仍可回读。 */ async () => {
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
void test('formula cells are rejected instead of trusting cached values', /* 模板含公式时不能信任缓存值，必须标记该单元格。 */ async () => {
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

void test('punches already present in original data are duplicates with explicit provenance', /* 原始打卡已包含相同时点时，重复项需标明原始来源。 */ async () => {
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

void test('2000 limit applies to filled actions, not prefilled blank targets, and Excel row numbers remain exact', /* 两千条上限按填写的动作计数，保留原 Excel 行号。 */ async () => {
  const blank = row()
  blank.splice(3, 4, '', '', '', '')
  const rows = [...Array.from({ length: 2001 }, /* 为每个预置空白目标复制独立行。 */ () => [...blank]), row()]
  const p = await inspect(rows)
  assert.equal(p.rows.at(-1)!.row, 2012)
  assert.equal(p.rows.at(-1)!.status, '通过')
  await assert.rejects(
    /** 构造两千零一条已填写的操作，验证超量会被拒绝。 */
    () => inspect(Array.from({ length: 2001 }, /* 每个输入行都生成一条实际补录动作。 */ () => row())),
    /最多2000/
  )
})
