import test from 'node:test'
import assert from 'node:assert/strict'
import { read, utils } from 'xlsx'
import { exportWorksheet, importWorkbook } from '../src/domain/spreadsheet.ts'
import { createProject } from '../src/domain/project.ts'
import { validateProject } from '../src/domain/project-validation.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'

void test('CSV rejects formula text including headers without changing XLSX literal values', /* CSV 表头和内容均拦截公式文本，工作簿的字面值保持原样。 */ () => {
  for (const value of ['=1+1', '+SUM(A1)', '-1+2', '@SUM(A1)', '\tvalue', '\rvalue', '\nvalue', '＝1+1', '＋1', '－1', '＠SUM(A1)', '  =1+1', ' \tvalue']) {
    assert.throws(/* CSV 中可能解释为公式的值应在导出时拒绝。 */ () => exportWorksheet([[value]], 'test', 'csv'), /XLSX/)
    const book = read(exportWorksheet([[value]], 'test'), { type: 'array' })
    assert.equal(book.Sheets.test.A1.t, 's')
    assert.equal(book.Sheets.test.A1.v, value)
    assert.equal(book.Sheets.test.A1.f, undefined)
  }
  assert.match(new TextDecoder().decode(exportWorksheet([['value'], [-12]], 'test', 'csv')), /-12/)
})

void test('import rejects excessive worksheet ranges, column count and text length', /* 导入时检查工作表范围、列数和文本长度的限制。 */ () => {
  for (const rows of [Array.from({ length: 100002 }, /* 各行生成一个短文本单元格，用于构造边界数据量。 */ () => ['x']), [Array(257).fill('x')], [['x'.repeat(32768)]]]) {
    const csv = rows.map(/* 将当前行按 CSV 语法写入合成容量样例。 */ row => row.join(',')).join('\n')
    assert.throws(/* 对违反尺寸或文本限制的 CSV 执行导入。 */ () => importWorkbook(new TextEncoder().encode(csv), 'test.csv'), /上限|超过/)
  }
})

void test('v4 backups include review records, reject coercible versions and preserve authenticated encryption', /* 新版备份保留复核记录和认证加密，拒绝隐式类型转换的版本值。 */ async () => {
  const project = createProject(new TextEncoder().encode('name\nx'), 'a.csv', 'cleaning')
  project.version = 4
  project.cleaningReviews = [{ sourceVersionId: project.versions[0].id, entries: [['[1,0,"rule","x","x","message"]', 'batch']] }]
  for (const password of [undefined, 'test-password']) {
    const packed = await packProject(project, password)
    assert.equal(JSON.parse(packed).format, 'jx-project-v4')
    assert.deepEqual(await unpackProject(packed, password), project)
  }
  assert.throws(/* 项目版本使用字符串时不得隐式转为有效数字。 */ () => validateProject({ ...project, version: '4' }))
  assert.throws(/* 拒绝指向不存在来源版本的清洗复核条目。 */ () => validateProject({ ...project, cleaningReviews: [{ sourceVersionId: 'missing', entries: [] }] }))
  const encrypted = await packProject(project, 'correct')
  await assert.rejects(unpackProject(encrypted, 'wrong'))
})

void test('safe CSV remains round-trip compatible', /* 安全 CSV 写出后应能按原值回读。 */ () => {
  const rows = [['title', 'value'], ['a,"b', -20], ['普通文本', 0]]
  const book = importWorkbook(exportWorksheet(rows, 'test', 'csv'), 'a.csv')
  assert.equal(utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]], { header: 1 })[1][0], 'a,"b')
})
