import test from 'node:test'
import assert from 'node:assert/strict'
import { readOfflineHelp } from '../src/help-admin/offline-help.ts'

void test('离线帮助保留平台发布的顺序、文字和图片，过期地址不能进入交付包', /* 既核对管理员改写的文字，也核对配图须完整内嵌。 */ () => {
  const id = 'asset:00000000-1111-2222-3333-abcdef012345'
  const doc = { schema: 1, categories: [{id:'z',title:'线上目录'}], articles: [{id:'a',categoryId:'z',title:'已发布的问题',steps:[{id:'s',title:'已发布的步骤',text:'用户修改过的说明',image:id}],related:[],result:'完成'}] }
  const value = { version:'00000000-1111-2222-3333-abcdef012345', document:doc, images:{[id]:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jQWcAAAAASUVORK5CYII='} }
  assert.deepEqual(readOfflineHelp(JSON.stringify(value),new Set()),value)
  for (const images of [{}, { [id]: 'https://example.com/temporary.png' }]) {
    assert.throws(/* 缺图或临时链接必须中止离线打包。 */ () => readOfflineHelp(JSON.stringify({...value,images}),new Set()), /缺少已发布的帮助配图/)
  }
})
