import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateHelp, removeArticle, moveItem, type HelpDocument } from '../src/help-admin/model.ts'
const doc: HelpDocument = { schema: 1, categories: [{ id: 'import', title: '导入' }], articles: [{ id: 'upload', categoryId: 'import', title: '如何上传', steps: [{ id: 's1', title: '选择文件', text: '点击选择文件', image: 'builtin:upload' }], result: '', related: [] }] }
void test('help document validation rejects structural and unsafe image references', () => {
  assert.deepEqual(validateHelp(doc, new Set(['upload'])), doc)
  assert.throws(() => validateHelp({ ...doc, schema: '1' }, new Set(['upload'])))
  assert.throws(() => validateHelp(doc, new Set()))
  const bad = structuredClone(doc); bad.articles[0].steps[0].image = 'javascript:alert(1)'
  assert.throws(() => validateHelp(bad, new Set()))
  bad.articles[0].steps[0].image = ''; bad.articles[0].related = ['missing']
  assert.throws(() => validateHelp(bad, new Set()))
  bad.articles[0].related = []; bad.articles.push(bad.articles[0])
  assert.throws(() => validateHelp(bad, new Set()))
})
void test('deleting questions removes related links; sorting preserves other items', () => {
  const two = structuredClone(doc); two.articles.push({ ...two.articles[0], id: 'other', related: ['upload'] })
  assert.deepEqual(removeArticle(two, 'upload').articles[0].related, [])
  assert.deepEqual(moveItem(['a', 'b', 'c'], 0, -1), ['a', 'b', 'c'])
  assert.deepEqual(moveItem(['a', 'b', 'c'], 1, 1), ['a', 'c', 'b'])
})
