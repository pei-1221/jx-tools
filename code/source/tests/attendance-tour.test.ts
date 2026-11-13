import assert from 'node:assert/strict'
import test from 'node:test'
import { attendanceTours, readTourMemory } from '../src/attendance/tour-steps.ts'
void test('new attendance users see each unvisited page; legacy users stay quiet', () => {
  assert.deepEqual(readTourMemory(null, false), { version: 1, legacy: false, seen: [] })
  assert.equal(readTourMemory(null, true).legacy, true)
})
void test('a new user who imports a project remains new for later pages', () => {
  const saved = JSON.stringify({ version: 1, legacy: false, seen: ['entry', 'rules'] })
  assert.deepEqual(readTourMemory(saved, true), { version: 1, legacy: false, seen: ['entry', 'rules'] })
})
void test('corrupt preferences cannot block attendance; unknown pages are removed', () => {
  assert.equal(readTourMemory('{bad', true).legacy, true)
  assert.deepEqual(readTourMemory('{"version":1,"legacy":false,"seen":["entry","unknown",null]}', false).seen, ['entry'])
})
void test('guide covers existing import, rules, review, supplement and export screens', () => {
  assert.deepEqual(Object.keys(attendanceTours), ['entry', 'import', 'rules', 'review', 'days', 'hours', 'detail', 'record', 'bulk', 'bulkPreview', 'export'])
  assert.match(attendanceTours.record.at(-1)!.text, /先点击“预览调整”.*再点击“确认保存并更新考勤”/)
  assert.match(attendanceTours.bulkPreview.at(-1)!.text, /明确选择/)
  assert.match(attendanceTours.export.at(-1)!.text, /Excel 或 WPS/)
})
