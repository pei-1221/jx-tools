import assert from 'node:assert/strict'
import test from 'node:test'
import { runCleaning } from '../src/cleaning/engine.ts'
import { convertCell } from '../src/cleaning/conversions.ts'
import { validateCleaningSteps } from '../src/cleaning/validation.ts'
import type { CleaningStep, CleaningOperation } from '../src/cleaning/types.ts'
import type { Cell } from '../src/domain/spreadsheet.ts'
import { createProject, resultVersion } from '../src/domain/project.ts'
import type { DataVersion } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { validateProject } from '../src/domain/project-validation.ts'
/** 创建指定操作的清洗步骤，并按场景覆盖选项。 */
const step = (operation: CleaningOperation, extra: Partial<CleaningStep> = {}): CleaningStep => ({
  id: crypto.randomUUID(),
  operation,
  columns: [0],
  ...extra,
})
/** 用二维清洗样例创建带源行号的数据版本。 */
const input = (rows: Cell[][]): DataVersion => ({
  id: 'source',
  label: 'source',
  sheetName: 'Sheet1',
  kind: 'source',
  rows,
  date1904: false,
  sourceRows: rows.slice(1).map(/* 将数据数组索引换算成含表头的工作表行号。 */ (_, i) => i + 2),
})

void test('ordered steps clean immutable values, report exact source rows and preserve original byte representations', /* 按序清洗不可变输入，报告准确源行并保留原始文件字节。 */ () => {
  const original = input([
      ['名称', '金额'],
      [' 甲 ', '1,000元'],
      ['甲', '1,000元'],
      ['乙', '待确认'],
    ]),
    before = structuredClone(original)
  const preview = runCleaning(original, [
    step('trim'),
    step('amount', { columns: [1], value: '元' }),
    step('deduplicate', { columns: [0, 1], keep: 'first' }),
  ])
  assert.deepEqual(preview.rows, [
    ['名称', '金额'],
    ['甲', 1000],
    ['乙', '待确认'],
  ])
  assert.deepEqual(preview.sourceRows, [2, 4])
  assert.equal(preview.removedRows, 1)
  assert.equal(preview.issues[0].row, 4)
  assert.equal(preview.issues[0].inputRow, 3)
  assert.equal(preview.issues[0].original, '待确认')
  assert.deepEqual(original, before)
})
void test('duplicate comparison is type-sensitive and supports composite keys and keep-last while retaining input order', /* 组合键去重区分值类型，保留末条时不打乱输入顺序。 */ () => {
  const original = input([
    ['订单', '金额'],
    ['001', '10'],
    ['001', '20'],
    ['001', '10'],
    ['002', 10],
    ['002', '10'],
  ])
  assert.deepEqual(
    runCleaning(original, [step('deduplicate', { columns: [0, 1], keep: 'last' })]).sourceRows,
    [3, 4, 5, 6]
  )
  assert.deepEqual(
    runCleaning(original, [step('deduplicate', { columns: [0], keep: 'first' })]).sourceRows,
    [2, 5]
  )
})
void test('mark duplicates exports a real new column and does not remove data or overwrite an existing mark column', /* 重复标记作为真实新列导出，不移除数据或覆盖已有标记列。 */ () => {
  const p = runCleaning(
    input([
      ['键', '重复标记'],
      ['a', '原'],
      ['a', '原'],
      ['b', '原'],
    ]),
    [step('markDuplicates')]
  )
  assert.equal(p.rows[0][2], '重复标记（清洗）')
  assert.deepEqual(
    p.rows.slice(1).map(/* 读取新增的真实标记列。 */ (row) => row[2]),
    ['重复', '重复', '']
  )
  assert.equal(p.removedRows, 0)
  assert.equal(p.changedRows, 2)
})
void test('blank removal uses the entire row, preserves zero/false/whitespace, and requires an explicit trim to remove spaces', /* 判空按整行，保留零、假值和空格，须显式修剪空格。 */ () => {
  const original = input([
    ['a', 'b'],
    [null, ''],
    ['', '保留'],
    [0, null],
    [false, null],
    [' ', null],
  ])
  assert.deepEqual(
    runCleaning(original, [step('removeEmptyRows', { columns: [0, 1] })]).sourceRows,
    [3, 4, 5, 6]
  )
  assert.deepEqual(
    runCleaning(original, [
      step('trim', { columns: [0, 1] }),
      step('removeEmptyRows', { columns: [0, 1] }),
    ]).sourceRows,
    [3, 4, 5]
  )
})
void test('numeric conversions protect leading zeros, long numbers, malformed commas, unknown units, blanks and booleans', /* 数值转换保护前导零、长数字、错误分隔符、未知单位、空值及布尔值。 */ () => {
  for (const operation of ['number', 'amount', 'percent'] as const) {
    const s = step(operation, { value: '元' })
    for (const cell of [null, '']) assert.equal(convertCell(cell, s, false), cell)
  }
  assert.equal(convertCell('1,000元', step('amount', { value: '元' }), false), 1000)
  assert.equal(convertCell('￥ 2,500.20', step('amount', { value: '￥' }), false), 2500.2)
  assert.equal(convertCell('-1,000.25', step('number'), false), -1000.25)
  assert.equal(convertCell('25%', step('percent'), false), 0.25)
  assert.equal(convertCell(0.25, step('percent'), false), 0.25)
  for (const cell of ['00123', '1234567890123456', '12,34', '1万元', '1e3', 'NaN', true])
    assert.throws(/* 金额转换拒绝丢失前导零、超精度、分组错误及不支持的单位或类型。 */ () => convertCell(cell, step('amount', { value: '元' }), false))
  assert.throws(/* 百分比缺少百分号或明示解释时不得默认为百分数。 */ () => convertCell('0.25', step('percent'), false))
})
void test('date conversion validates dates, rejects ambiguous and fractional dates, and handles both Excel date systems', /* 日期转换检查歧义、小数和有效性，并覆盖两种 Excel 日期系统。 */ () => {
  const s = step('date', { format: 'YYYY-MM-DD' })
  for (const value of ['2026/11/1', '2026.11.1', '2026年11月1日'])
    assert.equal(convertCell(value, s, false), '2026-11-01')
  for (const value of ['01/02/2026', '2026-02-29', '2026/10/32', 45292.5, 60])
    assert.throws(/* 以当前配置转换歧义或无效日期，应保留错误。 */ () => convertCell(value, s, false))
  assert.equal(convertCell(45292, s, false), '2024-01-01')
  assert.equal(convertCell(45292 - 1462, s, true), '2024-01-01')
  assert.equal(convertCell(0, s, true), '1904-01-01')
})
void test('time conversion preserves seconds and refuses silent truncation; decimal rounding is explicit', /* 转换时间保留秒，不静默截断，取整规则须显式指定。 */ () => {
  assert.equal(convertCell('9:5', step('time', { format: 'HH:mm:ss' }), false), '09:05:00')
  assert.equal(convertCell('09:05:00', step('time', { format: 'HH:mm' }), false), '09:05')
  assert.throws(/* 分钟格式会丢失输入中的秒数时拒绝转换。 */ () => convertCell('09:05:23', step('time', { format: 'HH:mm' }), false))
  assert.throws(/* 二十四点不属于有效当日时刻。 */ () => convertCell('24:00', step('time', { format: 'HH:mm:ss' }), false))
  assert.equal(convertCell(1.239, step('round', { digits: 2 }), false), 1.24)
  assert.equal(convertCell(1.005, step('round', { digits: 2 }), false), 1.01)
  assert.equal(convertCell(-1.005, step('round', { digits: 2 }), false), -1.01)
})
void test('text transforms are explicit and invisible cleanup preserves tabs, line breaks and joiners', /* 文本整理按选项执行，清理不可见字符时保留制表符、换行和连接符。 */ () => {
  assert.equal(
    convertCell('甲\u200b\u0000\t\n\u200d乙', step('invisible'), false),
    '甲\t\n\u200d乙'
  )
  assert.equal(convertCell('Ａ１　甲', step('halfWidth'), false), 'A1 甲')
  assert.equal(convertCell('A1 甲', step('fullWidth'), false), 'Ａ１　甲')
  assert.equal(
    convertCell('a.a', step('replace', { value: '.', replacement: '$&' }), false),
    'a$&a'
  )
  assert.equal(convertCell('a  b\nc', step('collapseSpaces'), false), 'a b\nc')
  assert.equal(convertCell('a b\nc', step('removeSpaces'), false), 'ab\nc')
})
void test('malformed or excessive step configurations cannot enter the project or execute', /* 异常或超量步骤配置不能进入项目或执行。 */ () => {
  for (const steps of [
    [step('trim', { columns: [] })],
    [step('trim', { columns: [9] })],
    [step('replace', { value: '', replacement: '' })],
    [step('round', { digits: 10 })],
    [step('date', { format: 'unknown' })],
    Array.from({ length: 41 }, /* 生成多条清理空格步骤，以构造数量超限的配置。 */ () => step('trim')),
  ])
    assert.throws(/* 超量步骤及重复步骤标识均应被配置校验拒绝。 */ () => validateCleaningSteps(steps, 2))
  const s = step('trim')
  assert.throws(/* 超量步骤及重复步骤标识均应被配置校验拒绝。 */ () => validateCleaningSteps([s, s], 2))
  assert.throws(/* 空输入和空步骤不能执行清洗。 */ () => runCleaning(input([]), []))
})
void test('new pipeline and result provenance survive plain/encrypted backup; mismatched results are rejected', /* 备份恢复后核对新流水线和结果来源，拒绝错配的结果。 */ async () => {
  let p = createProject(
    new TextEncoder().encode('名称,金额\n 甲 ,1000元\n'),
    'test.csv',
    'cleaning'
  )
  const data = p.versions[0],
    pipeline = [step('trim'), step('amount', { columns: [1], value: '元' })],
    preview = runCleaning(data, pipeline)
  const output = {
    ...resultVersion(data, 'cleaning', preview.rows, 'cleaning', { pipeline }, '确认执行'),
    sourceRows: preview.sourceRows,
  }
  p = {
    ...p,
    versions: [...p.versions, output],
    modules: { ...p.modules, cleaning: { ...p.modules.cleaning, pipeline, resultId: output.id } },
  }
  validateProject(p)
  for (const password of [undefined, 'test-local'])
    assert.deepEqual(await unpackProject(await packProject(p, password), password), p)
  const bad = structuredClone(p)
  bad.modules.cleaning.pipeline = [step('upper')]
  assert.throws(/* 篡改来源或结果后的项目必须无法通过验证。 */ () => validateProject(bad), /不一致/)
  assert.equal(p.modules.attendance.inputId, '')
})
void test('100000 rows retain provenance and produce exact conversion counts without changing other columns', /* 用十万行核算转换条数与来源，其他列不应改变。 */ () => {
  const p = input([
    ['编码', '金额'],
    ...Array.from({ length: 100000 }, /* 生成八位前导零标识及含单位的金额文本。 */ (_, i) => [String(i).padStart(8, '0'), '1,000元']),
  ])
  const result = runCleaning(p, [step('amount', { columns: [1], value: '元' })])
  assert.equal(result.changedRows, 100000)
  assert.equal(result.issues.length, 0)
  assert.equal(result.rows[100000][0], '00099999')
  assert.equal(result.rows[100000][1], 1000)
  assert.equal(result.sourceRows[99999], 100001)
})
