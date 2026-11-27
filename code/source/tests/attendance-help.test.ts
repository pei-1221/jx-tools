import test from 'node:test'
import assert from 'node:assert/strict'
import { helpArticles, helpChapters, searchHelp } from '../src/attendance/help-content.ts'
import { readTourMemory, tourStorageKey } from '../src/attendance/tour-steps.ts'
void test('help chapters, links and actionable screenshot references are complete', /* 检查帮助章节、跳转链接和操作配图的引用完整性。 */ () => {
  const ids = new Set(helpArticles.map(/* 取出帮助文章标识以核对唯一性和交叉引用。 */ a => a.id))
  assert.equal(ids.size, helpArticles.length)
  assert.ok(helpChapters.includes('考勤场景示例'))
  for (let chapter = 0; chapter < helpChapters.length; chapter++) assert.ok(helpArticles.some(/* 确认每个帮助章节都有关联文章。 */ a => a.chapter === chapter))
  for (const article of helpArticles) {
    assert.ok(article.steps.length >= 2)
    assert.ok(article.result)
    for (const id of article.related) assert.ok(ids.has(id), `${article.id} links to missing ${id}`)
    for (const step of article.steps) assert.match(step.shot, /^[a-z][a-z-]+$/)
  }
})
void test('help search finds scenarios across titles and steps and handles empty results', /* 按标题及步骤搜索帮助场景，同时验证无结果的表现。 */ () => {
  assert.ok(searchHelp('13:00').some(/* 按指定标识查找午休或休息日相关帮助。 */ a => a.id === 'lunch'))
  assert.ok(searchHelp('休息日 打卡').some(/* 按指定标识查找午休或休息日相关帮助。 */ a => a.id === 'rest-work'))
  assert.equal(searchHelp('不存在的功能XYZ').length, 0)
  assert.equal(searchHelp('  ').length, helpArticles.length)
})
void test('roster help covers the rule actions and the monthly scope of a saved plan', () => {
  const find = (id: string) => helpArticles.find(article => article.id === id)!
  const roster = find('roster')
  const plan = find('roster-plans')
  assert.ok(roster.related.includes(plan.id))
  assert.ok(roster.related.includes('roster-transfer'))
  const instructions = roster.steps.map(step => step.text).join(' ')
  for (const label of ['考勤排班设置', '新增规则', '复制', '编辑', '删除', '可保存到方案', '仅本月使用']) assert.ok(instructions.includes(label), label)
  assert.ok(searchHelp('临时调班').some(article => article.id === 'roster-transfer'))
  assert.ok(searchHelp('套用到本月').some(article => article.id === plan.id))
  assert.match(plan.steps[1].text, /指定日期和临时调班继续保留/)
  assert.doesNotMatch(instructions, /添加安排|保存并预览|查看与编辑规则/)
})
void test('renaming the tour retains existing and legacy users read preferences', /* 修改指引名称后仍能读取新旧用户原有阅读记录。 */ () => {
  assert.equal(tourStorageKey, 'jx:attendance-tour:v1')
  const seen = { version: 1 as const, legacy: false, seen: ['entry' as const, 'rules' as const] }
  assert.deepEqual(readTourMemory(JSON.stringify(seen), false), seen)
  assert.equal(readTourMemory(null, true).legacy, true)
})
