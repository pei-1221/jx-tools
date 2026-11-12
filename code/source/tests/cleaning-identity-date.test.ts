import assert from 'node:assert/strict'
import test from 'node:test'
import { convertCell } from '../src/cleaning/conversions.ts'
import { runCleaning } from '../src/cleaning/engine.ts'
import { newStep } from '../src/cleaning/catalog.ts'
import { validateCleaningSteps } from '../src/cleaning/validation.ts'
import { createProject } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { saveCleaningPlan, executeCleaningPlan } from '../src/cleaning/project-actions.ts'
import type { Cell } from '../src/domain/spreadsheet.ts'
import type { DataVersion } from '../src/domain/project.ts'
import type { CleaningOperation, CleaningStep } from '../src/cleaning/types.ts'

const step = (op: CleaningOperation, extra: Partial<CleaningStep> = {}) => ({
  ...newStep(op, [0]),
  ...extra,
})
const convert = (
  value: Cell,
  op: CleaningOperation,
  extra: Partial<CleaningStep> = {},
  epoch = false
) => convertCell(value, step(op, extra), epoch)
const data = (rows: Cell[][]): DataVersion => ({
  id: 'input',
  label: 'input',
  sheetName: 'Sheet1',
  kind: 'source',
  date1904: false,
  rows,
  sourceRows: rows.slice(1).map((_, i) => i + 10),
})

void test('year-first compact dates, Chinese and fullwidth forms normalize without guessing invalid dates', () => {
  for (const v of [
    '20240105',
    20240105,
    '２０２４／１／５',
    '2024年1月5日',
    '2024年1月5',
    '2024.1.5',
  ])
    assert.equal(convert(v, 'date'), '2024-01-05')
  for (const v of ['20240230', 20241308, '2024/01-05', '00240105', '2024-01', '01052024'])
    assert.throws(() => convert(v, 'date'))
  assert.equal(convert('20240105', 'date', { format: 'YYYY年MM月DD日' }), '2024年01月05日')
})

void test('Excel 1900 and 1904 systems retain epoch differences and reject fake leap day or overflow', () => {
  assert.equal(convert(1, 'date'), '1900-01-01')
  assert.equal(convert(59, 'date'), '1900-02-28')
  assert.equal(convert(61, 'date'), '1900-03-01')
  assert.equal(convert(0, 'date', {}, true), '1904-01-01')
  assert.equal(convert(45294 - 1462, 'date', {}, true), '2024-01-03')
  assert.equal(convert(2958465, 'date'), '9999-12-31')
  for (const v of [0, -1, 60, 60.5, NaN, Infinity, 2958466, true])
    assert.throws(() => convert(v, 'date'))
})

void test('serial text requires explicit Excel mode, preventing arbitrary numeric text from becoming a date', () => {
  assert.throws(() => convert('45294', 'date'))
  assert.equal(convert('45294', 'date', { dateInput: 'excel' }), '2024-01-03')
  assert.throws(() => convert('20240105', 'date', { dateInput: 'excel' }))
  assert.throws(() => convert('2024/1/5', 'date', { dateInput: 'excel' }))
})

void test('short date order is explicit even when one order looks plausible', () => {
  assert.throws(() => convert('01/02/2024', 'date'))
  assert.throws(() => convert('13/02/2024', 'date'))
  assert.equal(convert('01/02/2024', 'date', { dateOrder: 'mdy' }), '2024-01-02')
  assert.equal(convert('01/02/2024', 'date', { dateOrder: 'dmy' }), '2024-02-01')
  assert.equal(convert('13/02/2024', 'date', { dateOrder: 'dmy' }), '2024-02-13')
  assert.throws(() => convert('13/02/2024', 'date', { dateOrder: 'mdy' }))
})

void test('two-digit years require both order and explicit century, persisted as configuration', () => {
  assert.throws(() => convert('01/02/24', 'date', { dateOrder: 'mdy' }))
  assert.throws(() => convert('01/02/24', 'date', { twoDigitYearBase: 2000 }))
  assert.equal(
    convert('01/02/24', 'date', { dateOrder: 'mdy', twoDigitYearBase: 2000 }),
    '2024-01-02'
  )
  assert.equal(
    convert('01/02/24', 'date', { dateOrder: 'dmy', twoDigitYearBase: 1900 }),
    '1924-02-01'
  )
})

void test('timestamp text retains seconds and fractional digits without timezone shifting', () => {
  assert.equal(convert('20240105 9:05', 'date'), '2024-01-05 09:05:00')
  assert.equal(convert('2024-1-5T09:05:23.123456', 'date'), '2024-01-05 09:05:23.123456')
  assert.equal(
    convert('2024-1-5 09:05:00', 'date', { format: 'YYYY/MM/DD' }),
    '2024/01/05 09:05:00'
  )
  for (const v of [
    '2024-1-5T09:05:00Z',
    '2024-1-5T09:05:00+08:00',
    '2024-1-5 24:00',
    '2024-1-5 09:60',
  ])
    assert.throws(() => convert(v, 'date'))
  assert.throws(() => convert('2024-1-5 09:05', 'date', { dateTime: 'reject' }))
})

void test('fractional Excel dates preserve whole-second time; subsecond or legacy configurations never truncate', () => {
  assert.equal(convert(45294.5, 'date'), '2024-01-03 12:00:00')
  assert.equal(convert(45294 + (9 * 3600 + 5 * 60 + 23) / 86400, 'date'), '2024-01-03 09:05:23')
  assert.equal(convert('45294.5', 'date', { dateInput: 'excel' }), '2024-01-03 12:00:00')
  assert.throws(() => convert(45294 + 0.5 / 86400, 'date'))
  assert.throws(() => convert(45294.5, 'date', { dateTime: undefined }))
})

void test('phone normalization handles country prefixes, fullwidth, separators and text output', () => {
  for (const v of [
    '+86 138-0000-0002',
    '008613800000002',
    '8613800000002',
    '１３８０００００００２',
    '(+86) 138 0000 0002',
    13800000002,
  ])
    assert.equal(convert(v, 'phone'), '13800000002')
  assert.equal(convert('13800000002', 'phone', { phoneOutput: 'international' }), '+8613800000002')
})

void test('invalid or multi-valued phones are preserved as issues instead of silently concatenated', () => {
  for (const v of [
    '13800000002转123',
    '13800000002,13800000003',
    '+1 202-555-0123',
    '1380000000',
    '12800000002',
    '138)00000002',
    '1.38e10',
    false,
    -1,
    Number.MAX_SAFE_INTEGER + 1,
  ])
    assert.throws(() => convert(v, 'phone'))
})

void test('generic phone mode only tidies separators and retains leading zeros and foreign codes as text', () => {
  assert.equal(convert('020-00123456', 'phone', { phoneRegion: 'generic' }), '02000123456')
  assert.equal(convert('+1 (202) 555-0123', 'phone', { phoneRegion: 'generic' }), '+12025550123')
})

void test('resident ID normalization preserves text and validates birthday, sequence and checksum', () => {
  for (const v of [
    '11010519491231002x',
    ' 110105 19491231 002X ',
    '１１０１０５１９４９１２３１００２ｘ',
  ])
    assert.equal(convert(v, 'certificate'), '11010519491231002X')
  for (const v of [
    110105194912310020,
    '110105194912310021',
    '11010519490230002X',
    '11010519491231000X',
    '110105491231002',
    '110***002X',
  ])
    assert.throws(() => convert(v, 'certificate'))
})

void test('generic certificate mode does not pretend to validate identity', () => {
  assert.equal(convert(' ab-001 ', 'certificate', { certificateMode: 'generic' }), 'AB-001')
  for (const v of [123, 'A/B', '一二三', 'a'.repeat(65)])
    assert.throws(() => convert(v, 'certificate', { certificateMode: 'generic' }))
})

void test('email normalization preserves local case and tags while normalizing domain only', () => {
  assert.equal(convert(' Alice.Tag+Report@EXAMPLE.COM ', 'email'), 'Alice.Tag+Report@example.com')
  for (const v of [
    'a..b@example.com',
    'a@example',
    'a@-example.com',
    'a b@example.com',
    'a@example.com;b@example.com',
    '张三@example.com',
    '"a b"@example.com',
    123,
    'a'.repeat(65) + '@example.com',
  ])
    assert.throws(() => convert(v, 'email'))
})

void test('empty values remain empty for all new operations, and invalid option values are blocked', () => {
  for (const op of ['date', 'phone', 'certificate', 'email'] as const)
    for (const v of [null, '']) assert.equal(convert(v, op), v)
  for (const patch of [
    { dateOrder: 'auto' },
    { dateInput: 'guess' },
    { dateTime: 'truncate' },
    { twoDigitYearBase: 2020 },
    { phoneRegion: 'guess' },
    { phoneOutput: 'number' },
    { certificateMode: 'unchecked' },
  ])
    assert.throws(() => validateCleaningSteps([{ ...step('date'), ...patch }], 1))
})

void test('new operations combine immutably with exact source rows; failures preserve original values', () => {
  const original = data([
    ['日期', '手机', '证件', '邮箱'],
    ['20240105', '+86 138-0000-0002', '11010519491231002x', ' Alice@EXAMPLE.COM '],
    ['2024-13-08', 'bad', '110105194912310021', 'bad'],
  ])
  const before = structuredClone(original)
  const steps = (['date', 'phone', 'certificate', 'email'] as const).map((op, i) => ({
    ...step(op),
    columns: [i],
  }))
  const result = runCleaning(original, steps)
  assert.deepEqual(original, before)
  assert.deepEqual(result.rows[1], [
    '2024-01-05',
    '13800000002',
    '11010519491231002X',
    'Alice@example.com',
  ])
  assert.deepEqual(result.rows[2], original.rows[2])
  assert.deepEqual(result.sourceRows, [10, 11])
  assert.deepEqual(
    result.issues.map((i) => [i.row, i.column]),
    [
      [11, 0],
      [11, 1],
      [11, 2],
      [11, 3],
    ]
  )
})

void test('new date and identity configurations survive ordinary and encrypted project roundtrips', async () => {
  const p = createProject(
    new TextEncoder().encode(
      '日期,手机,证件,邮箱\n01/02/24,13800000002,11010519491231002x,A@EXAMPLE.COM\n'
    ),
    'local.csv',
    'cleaning'
  )
  const steps = [
    step('date', { dateOrder: 'dmy', twoDigitYearBase: 2000 }),
    { ...step('phone', { phoneOutput: 'international' }), columns: [1] },
    { ...step('certificate'), columns: [2] },
    { ...step('email'), columns: [3] },
  ]
  const planned = saveCleaningPlan(p, p.modules.cleaning.inputId, steps)
  const done = executeCleaningPlan(planned, planned.modules.cleaning.inputId, steps)
  for (const password of [undefined, 'local-only']) {
    const restored = await unpackProject(await packProject(done, password), password)
    assert.deepEqual(restored.bytes, done.bytes)
    assert.notEqual(restored.version, 1)
    if (restored.version === 1) throw new Error('Expected modern project')
    assert.deepEqual(restored.sources, done.sources)
    assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(JSON.stringify(done)))
  }
})

void test('100000-row date and identity processing retains types, sources and the unmodified input', (t) => {
  const original = data([
    ['日期', '手机', '证件', '邮箱'],
    ...Array.from({ length: 100000 }, () => [
      '20240105',
      '+86 138-0000-0002',
      '11010519491231002x',
      ' Alice@EXAMPLE.COM ',
    ]),
  ])
  const steps = (['date', 'phone', 'certificate', 'email'] as const).map((op, i) => ({
    ...step(op),
    columns: [i],
  }))
  const start = performance.now()
  const result = runCleaning(original, steps)
  t.diagnostic(`100000 rows / 4 operations: ${Math.round(performance.now() - start)}ms`)
  assert.equal(result.rows.length, 100001)
  assert.equal(result.issues.length, 0)
  assert.equal(result.sourceRows[99999], 100009)
  assert.deepEqual(result.rows[100000], [
    '2024-01-05',
    '13800000002',
    '11010519491231002X',
    'Alice@example.com',
  ])
  assert.deepEqual(original.rows[1], [
    '20240105',
    '+86 138-0000-0002',
    '11010519491231002x',
    ' Alice@EXAMPLE.COM ',
  ])
})
