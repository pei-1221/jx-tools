import assert from 'node:assert/strict'
import test from 'node:test'

void test('验收后台读取发布快照的原文、空配图和上传图，编辑后可继续读取原发布版', /* 验证验收后台读取发布快照的原文、空配图和上传图，编辑后可继续读取原发布版。 */ async () => {
  const { fixtures } = await import(new URL('../scripts/help-fixture.mjs', import.meta.url).href)
  const guide = fixtures.attendance
  const actor = { uid: 'test-editor', anonymous: false }
  const id = 'asset:12345678-1234-1234-1234-123456789abc'
  const image = 'data:image/png;base64,iVBORw0KGgo'
  const document = { schema: 1, categories: [{ id: 'import', title: '导入' }], articles: [
    { id: 'formats', categoryId: 'import', title: '结构', steps: [{ id: 's1', title: '格式', text: '正文', image: '' }, { id: 's2', title: '读表', text: '配图', image: id }], result: '', related: [] },
  ] }
  const version = '613ab551-4c46-4f35-9743-bb0e7a957888'
  guide.seed({ version, document, images: { [id]: image } })
  try {
    const first = await guide.service.readerState(actor)
    assert.equal(first.state.publishedId, version)
    assert.deepEqual(first.state.draft, document)
    assert.equal(guide.images(first.state.draft)[id], image)
    const changed = structuredClone(first.state.draft)
    changed.articles[0].title = '待发布修改'
    await guide.service.save(actor, first.state.revision, changed)
    assert.deepEqual((await guide.service.readerState(actor)).published, document)
    assert.equal(await fixtures.cleaning.service.publicVersion(), null)
  } finally { guide.reset() }
})
