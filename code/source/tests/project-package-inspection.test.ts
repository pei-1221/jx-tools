import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspectPackage, unpackProject } from '../src/domain/project-package.ts'

void test('package picker recognizes current and legacy envelopes without decrypting or accepting contents', /* 选择器识别当前及旧封套，无需解密或信任包内数据。 */ async () => {
  for (const format of ['jianxu-project-v1', 'jx-project-v2']) {
    for (const mode of ['plain', 'encrypted']) {
      const text = JSON.stringify({ format, mode, payload: 'invalid-inner-data' })
      assert.deepEqual(inspectPackage(text), { mode })
      await assert.rejects(unpackProject(text))
    }
  }
})
void test('package picker rejects malformed, unsupported and ordinary spreadsheet files', /* 选择器应拒绝畸形包、未知版本及普通表格。 */ () => {
  for (const text of ['bad json', 'null', '{}', '{"format":"jx-project-v2","mode":"other","payload":"x"}', '{"format":"unknown","mode":"plain","payload":"x"}']) {
    assert.throws(/* 对无效或不受支持的封套运行包头检查。 */ () => inspectPackage(text), /无法识别|不支持/)
  }
})
