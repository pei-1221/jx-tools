import assert from 'node:assert/strict'
import test from 'node:test'
import { attendanceTours, readTourMemory } from '../src/attendance/tour-steps.ts'
void test('new attendance users see each unvisited page; legacy users stay quiet', /* 新用户每页首次看到指引，已使用产品的用户保持其偏好。 */ () => {
  assert.deepEqual(readTourMemory(null, false), { version: 1, legacy: false, seen: [] })
  assert.equal(readTourMemory(null, true).legacy, true)
})
void test('a new user who imports a project remains new for later pages', /* 新用户导入项目后，其他尚未访问的页面仍显示首次指引。 */ () => {
  const saved = JSON.stringify({ version: 1, legacy: false, seen: ['entry', 'rules'] })
  assert.deepEqual(readTourMemory(saved, true), { version: 1, legacy: false, seen: ['entry', 'rules'] })
})
void test('corrupt preferences cannot block attendance; unknown pages are removed', /* 偏好损坏不应阻塞考勤，未知页面键须过滤。 */ () => {
  assert.equal(readTourMemory('{bad', true).legacy, true)
  assert.deepEqual(readTourMemory('{"version":1,"legacy":false,"seen":["entry","unknown",null]}', false).seen, ['entry'])
})
void test('guide covers existing import, rules, review, supplement and export screens', /* 核对指引覆盖现有导入、规则、审核、补录及导出页面。 */ () => {
  assert.deepEqual(Object.keys(attendanceTours), ['entry', 'import', 'rules', 'review', 'days', 'hours', 'detail', 'record', 'bulk', 'bulkPreview', 'export'])
  assert.match(attendanceTours.record.at(-1)!.text, /先点击“预览调整”.*再点击“确认保存并更新考勤”/)
  assert.match(attendanceTours.bulkPreview.at(-1)!.text, /明确选择/)
  assert.match(attendanceTours.export.at(-1)!.text, /Excel 或 WPS/)
})
