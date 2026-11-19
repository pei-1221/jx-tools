import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectCleaning, inspectionSteps } from '../src/cleaning/inspection.ts'
import { correctCleaningIssue } from '../src/cleaning/corrections.ts'
import { compareCleaningPreview } from '../src/cleaning/comparison.ts'
import { runCleaning } from '../src/cleaning/engine.ts'
import { resultVersion } from '../src/domain/project.ts'
import type { DataVersion } from '../src/domain/project.ts'
import type { Cell } from '../src/domain/spreadsheet.ts'

/** 用二维清洗样例创建带源行号的数据版本。 */
function input(rows: Cell[][]): DataVersion {
  return {
    id: 'source',
    label: 'source',
    sheetName: 'Sheet1',
    kind: 'source',
    rows,
    sourceRows: rows.slice(1).map(/* 各行采用间隔十行的原始行号，防止误用数组序号。 */ (_, index) => (index + 1) * 10),
    date1904: false,
  }
}

void test('inspection detects eight categories and only checks explicitly selected required fields', /* 检查八类问题，必填只作用于用户明确指定的列。 */ () => {
  const row = [
    ' 甲 ',
    '20240105',
    '￥1,200 元',
    '+86 138-0000-0000',
    '11010519491231002x',
    'A@EXAMPLE.COM',
    '001',
  ]
  const source = input([
    ['姓名', '日期', '金额', '手机号', '身份证号', '邮箱', '编号'],
    row,
    row,
    [null, '2024-13-08', '1,2元', '100', '110105194912310021', 'a@@example.com', '002'],
  ])
  const original = structuredClone(source)
  /** 以给定必填列运行检查，按操作名组织诊断。 */
  const find = (required: number[]) =>
    Object.fromEntries(
      inspectCleaning(source, required, 7).findings.map(/* 留下每种清洗操作的改动数与错误数。 */ ({ step, changes, errors }) => [
        step.operation,
        [changes, errors],
      ])
    )
  assert.deepEqual(find([0]), {
    trim: [2, 0],
    deduplicate: [1, 0],
    required: [0, 1],
    date: [2, 1],
    amount: [2, 1],
    phone: [2, 1],
    certificate: [2, 1],
    email: [2, 1],
  })
  assert.deepEqual(find([]).required, [0, 0])
  assert.deepEqual(source, original)
})

void test('guide normalizes only selected suggestions, flags invalid values and removes only exact duplicates', /* 引导仅应用选中建议，标记无效值，仅移除完全重复行。 */ () => {
  const source = input([
    ['姓名', '日期', '手机号'],
    ['甲', '2024/01/01', '13800000000'],
    ['甲', '2024/01/01', '13800000000'],
    [' 甲 ', '2024/01/01', '13800000000'],
    ['乙', '2024/01/02', '10'],
  ])
  const inspection = inspectCleaning(source, [], 3)
  const steps = inspectionSteps(inspection, ['deduplicate', 'trim'], [])
  const preview = runCleaning(source, steps)
  assert.deepEqual(preview.sourceRows, [10, 30, 40])
  assert.equal(preview.rows[2][0], '甲')
  assert.equal(preview.rows[1][1], '2024/01/01')
  assert.equal(preview.issues[0].row, 40)
  assert.equal(preview.rows[3][2], '10')
  assert.deepEqual(inspectionSteps(inspection, [], steps), [])
})

void test('repair after deletion targets input identity, validates before saving and preserves the original', /* 删除后修正须定位原输入，保存前校验并保留原值。 */ () => {
  const source = input([
    ['编号', '日期'],
    ['01', '2024/01/01'],
    ['01', '2024/01/01'],
    ['02', '2024-13-08'],
  ])
  const plan = inspectionSteps(inspectCleaning(source, [], 2), ['deduplicate'], [])
  const preview = runCleaning(source, plan)
  const issue = preview.issues[0]
  assert.equal(issue.row, 30)
  assert.equal(issue.inputRow, 3)
  assert.throws(/* 输入不存在的日期进行手工修正，应阻止保存。 */ () => correctCleaningIssue(source, plan, issue, '2024-02-30'))
  const fixed = correctCleaningIssue(source, plan, issue, '2024/12/08')
  assert.deepEqual(fixed.preview.sourceRows, [10, 30])
  assert.equal(fixed.preview.rows[2][1], '2024-12-08')
  assert.equal(fixed.steps[1].corrections?.[0].original, '2024-13-08')
  assert.equal(fixed.preview.issues.length, 0)
  assert.equal(source.rows[3][1], '2024-13-08')
  assert.deepEqual(runCleaning(source, JSON.parse(JSON.stringify(fixed.steps))), fixed.preview)
  assert.throws(
    /** 修改过的原记录与先前修正依据不符时应停止。 */
    () =>
      runCleaning(source, [
        plan[0],
        {
          ...fixed.steps[1],
          corrections: [{ ...fixed.steps[1].corrections![0], inputRow: 4 }],
        },
      ]),
    /位置/
  )
  const before = {
    ...resultVersion(source, 'cleaning', preview.rows, 'cleaning', {}, '确认'),
    sourceRows: preview.sourceRows,
  }
  const comparison = compareCleaningPreview(source, fixed.preview, before, preview)
  assert.deepEqual(
    comparison.changedRows.map(/* 取出真实源行号，用于验证删除或纠正后的定位。 */ (row) => row.sourceRow),
    [30]
  )
  assert.equal(comparison.allRows[1].cells?.[1], '2024-13-08')
})

void test('filling a required email keeps format validation active in the same preview', /* 填入必填邮箱后，同一预览仍需检查邮箱格式。 */ () => {
  const source = input([['邮箱'], [null], ['Second@Example.COM']])
  const steps = inspectionSteps(inspectCleaning(source, [0], 1), [], [])
  const first = runCleaning(source, steps)
  assert.throws(/* 必填字段不能以纯空格作为修正结果。 */ () => correctCleaningIssue(source, steps, first.issues[0], '  '))
  const staged = correctCleaningIssue(source, steps, first.issues[0], 'typo')
  assert.equal(staged.preview.issues[0].step, 2)
  const fixed = correctCleaningIssue(
    source,
    staged.steps,
    staged.preview.issues[0],
    'First@EXAMPLE.COM'
  )
  assert.equal(fixed.preview.rows[1][0], 'First@example.com')
  assert.equal(fixed.preview.rows[2][0], 'Second@Example.COM')
  assert.equal(fixed.preview.issues.length, 0)
})
