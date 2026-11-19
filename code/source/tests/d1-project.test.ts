import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { cleanD0Rows } from '../src/domain/cleaning.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { importWorkbook, readWorksheet } from '../src/domain/spreadsheet.ts'

const project = {
  version: 1 as const,
  fileName: 'cleaning.csv',
  bytes: new Uint8Array(readFileSync(new URL('../docs/acceptance/d0/cleaning.csv', import.meta.url))),
  sheetName: 'Sheet1',
  cleaningSheet: 'Sheet1',
}

void test('plain and encrypted packages restore source, selection and reproducible cleaning results', /* 普通及加密包均须恢复源数据、当前选择和可复现的清洗结果。 */ async () => {
  const password = 'd1-test-only'
  const encrypted = await packProject(project, password)
  assert.ok(!encrypted.includes(project.fileName))
  for (const restored of [
    await unpackProject(await packProject(project)),
    await unpackProject(encrypted, password),
  ]) {
    assert.deepEqual(restored, project)
    const raw = readWorksheet(importWorkbook(restored.bytes, restored.fileName), restored.sheetName)
    const cleaned = cleanD0Rows(raw, 1)
    assert.equal(raw.length, 6)
    assert.deepEqual(cleaned.slice(1).map(/* 仅比较预期保留的前两列。 */ row => row.slice(0, 2)), [
      ['T01', '甲'], ['T02', '乙'], ['T03', '丙'], ['T04', '丁'],
    ])
    assert.equal(cleaned[2][2], raw[3][2])
  }
  await assert.rejects(unpackProject(encrypted, 'wrong'), /密码错误/)
  const envelope = JSON.parse(encrypted)
  envelope.payload = (envelope.payload[0] === 'A' ? 'B' : 'A') + envelope.payload.slice(1)
  await assert.rejects(unpackProject(JSON.stringify(envelope), password), /已损坏/)
})
