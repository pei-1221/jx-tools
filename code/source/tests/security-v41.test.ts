import test from 'node:test'
import assert from 'node:assert/strict'
import { read, utils } from 'xlsx'
import { exportWorksheet, importWorkbook } from '../src/domain/spreadsheet.ts'
import { createProject } from '../src/domain/project.ts'
import { validateProject } from '../src/domain/project-validation.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'

void test('CSV rejects formula text including headers without changing XLSX literal values', () => {
  for (const value of ['=1+1', '+SUM(A1)', '-1+2', '@SUM(A1)', '\tvalue', '\rvalue', '\nvalue', '＝1+1', '＋1', '－1', '＠SUM(A1)', '  =1+1', ' \tvalue']) {
    assert.throws(() => exportWorksheet([[value]], 'test', 'csv'), /XLSX/)
    const book = read(exportWorksheet([[value]], 'test'), { type: 'array' })
    assert.equal(book.Sheets.test.A1.t, 's')
    assert.equal(book.Sheets.test.A1.v, value)
    assert.equal(book.Sheets.test.A1.f, undefined)
  }
  assert.match(new TextDecoder().decode(exportWorksheet([['value'], [-12]], 'test', 'csv')), /-12/)
})

void test('import rejects excessive worksheet ranges, column count and text length', () => {
  for (const rows of [Array.from({ length: 100002 }, () => ['x']), [Array(257).fill('x')], [['x'.repeat(32768)]]]) {
    const csv = rows.map(row => row.join(',')).join('\n')
    assert.throws(() => importWorkbook(new TextEncoder().encode(csv), 'test.csv'), /上限|超过/)
  }
})

void test('v4 backups include review records, reject coercible versions and preserve authenticated encryption', async () => {
  const project = createProject(new TextEncoder().encode('name\nx'), 'a.csv', 'cleaning')
  project.version = 4
  project.cleaningReviews = [{ sourceVersionId: project.versions[0].id, entries: [['[1,0,"rule","x","x","message"]', 'batch']] }]
  for (const password of [undefined, 'test-password']) {
    const packed = await packProject(project, password)
    assert.equal(JSON.parse(packed).format, 'jx-project-v4')
    assert.deepEqual(await unpackProject(packed, password), project)
  }
  assert.throws(() => validateProject({ ...project, version: '4' }))
  assert.throws(() => validateProject({ ...project, cleaningReviews: [{ sourceVersionId: 'missing', entries: [] }] }))
  const encrypted = await packProject(project, 'correct')
  await assert.rejects(unpackProject(encrypted, 'wrong'))
})

void test('safe CSV remains round-trip compatible', () => {
  const rows = [['title', 'value'], ['a,"b', -20], ['普通文本', 0]]
  const book = importWorkbook(exportWorksheet(rows, 'test', 'csv'), 'a.csv')
  assert.equal(utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]], { header: 1 })[1][0], 'a,"b')
})
