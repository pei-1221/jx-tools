import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateHelp, removeArticle, moveItem, type HelpDocument } from '../src/help-admin/model.ts'
const doc: HelpDocument = { schema: 1, categories: [{ id: 'import', title: '导入' }], articles: [{ id: 'upload', categoryId: 'import', title: '如何上传', steps: [{ id: 's1', title: '选择文件', text: '点击选择文件', image: 'builtin:upload' }], result: '', related: [] }] }
void test('help document validation rejects structural and unsafe image references', /* 拒绝结构无效的帮助文档及不安全图片引用。 */ () => {
  assert.deepEqual(validateHelp(doc, new Set(['upload'])), doc)
  assert.throws(/* 文档版本为字符串时，校验不得隐式转换。 */ () => validateHelp({ ...doc, schema: '1' }, new Set(['upload'])))
  assert.throws(/* 尚未登记的上传资源不能作为有效图片引用。 */ () => validateHelp(doc, new Set()))
  const bad = structuredClone(doc); bad.articles[0].steps[0].image = 'javascript:alert(1)'
  assert.throws(/* 图片使用未经允许的脚本地址，校验应拒绝。 */ () => validateHelp(bad, new Set()))
  bad.articles[0].steps[0].image = ''; bad.articles[0].related = ['missing']
  assert.throws(/* 关联的问题标识不存在，禁止保存断链。 */ () => validateHelp(bad, new Set()))
  bad.articles[0].related = []; bad.articles.push(bad.articles[0])
  assert.throws(/* 两篇文章复用同一标识，应拒绝歧义引用。 */ () => validateHelp(bad, new Set()))
})
void test('deleting questions removes related links; sorting preserves other items', /* 删除问题时清理相关链接，排序不得改动其他项目。 */ () => {
  const two = structuredClone(doc); two.articles.push({ ...two.articles[0], id: 'other', related: ['upload'] })
  assert.deepEqual(removeArticle(two, 'upload').articles[0].related, [])
  assert.deepEqual(moveItem(['a', 'b', 'c'], 0, -1), ['a', 'b', 'c'])
  assert.deepEqual(moveItem(['a', 'b', 'c'], 1, 1), ['a', 'c', 'b'])
})
