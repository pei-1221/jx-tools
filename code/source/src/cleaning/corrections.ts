import type { DataVersion } from '../domain/project.ts'
import { runCleaning } from './engine.ts'
import type { CleaningIssue, CleaningStep } from './types.ts'

/** 依据问题定位信息修改指定源行的值。 */
export function correctCleaningIssue(
  input: DataVersion,
  steps: CleaningStep[],
  issue: CleaningIssue,
  value: string
) {
  if (!value.trim()) throw new Error('请输入核实后的正确值。')
  const index = issue.step - 1
  const step = steps[index]
  if (!step?.columns.includes(issue.column)) throw new Error('该异常已变化，请重新预览。')
  /** 校验待修改项是否与定位信息对应。 */
  const matches = (item: { inputRow: number; column: number }) =>
    item.inputRow === issue.inputRow && item.column === issue.column
  const existing = step.corrections?.find(matches)
  const next = steps.slice()
  next[index] = {
    ...step,
    corrections: [
      ...(step.corrections ?? []).filter(/* 保留满足“不满足“matches(item)””的记录。 */ (item) => !matches(item)),
      {
        inputRow: issue.inputRow,
        column: issue.column,
        original: existing ? existing.original : issue.original,
        value,
        reason: issue.message,
      },
    ],
  }
  const preview = runCleaning(input, next)
  const unresolved = preview.issues.find(/* 查找首个满足“步骤等于步骤且matches(item)”的记录。 */ (item) => item.step === issue.step && matches(item))
  if (unresolved) throw new Error(unresolved.message)
  return { steps: next, preview }
}
