import test from 'node:test'
import assert from 'node:assert/strict'
import { helpArticles, helpChapters, searchHelp } from '../src/attendance/help-content.ts'
import { readTourMemory, tourStorageKey } from '../src/attendance/tour-steps.ts'
void test('help chapters, links and actionable screenshot references are complete', () => {
  const ids = new Set(helpArticles.map(a => a.id))
  assert.equal(ids.size, helpArticles.length)
  assert.equal(helpChapters.length, 8)
  for (let chapter = 0; chapter < 8; chapter++) assert.ok(helpArticles.some(a => a.chapter === chapter))
  for (const article of helpArticles) {
    assert.ok(article.steps.length >= 2)
    assert.ok(article.result)
    for (const id of article.related) assert.ok(ids.has(id), `${article.id} links to missing ${id}`)
    for (const step of article.steps) assert.match(step.shot, /^[a-z][a-z-]+$/)
  }
})
void test('help search finds scenarios across titles and steps and handles empty results', () => {
  assert.ok(searchHelp('13:00').some(a => a.id === 'lunch'))
  assert.ok(searchHelp('休息日 打卡').some(a => a.id === 'rest-work'))
  assert.equal(searchHelp('不存在的功能XYZ').length, 0)
  assert.equal(searchHelp('  ').length, helpArticles.length)
})
void test('renaming the tour retains existing and legacy users read preferences', () => {
  assert.equal(tourStorageKey, 'jx:attendance-tour:v1')
  const seen = { version: 1 as const, legacy: false, seen: ['entry' as const, 'rules' as const] }
  assert.deepEqual(readTourMemory(JSON.stringify(seen), false), seen)
  assert.equal(readTourMemory(null, true).legacy, true)
})
