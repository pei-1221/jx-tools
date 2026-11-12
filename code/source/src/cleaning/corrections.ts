import type { DataVersion } from '../domain/project.ts'
import { runCleaning } from './engine.ts'
import type { CleaningIssue, CleaningStep } from './types.ts'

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
  const matches = (item: { inputRow: number; column: number }) =>
    item.inputRow === issue.inputRow && item.column === issue.column
  const existing = step.corrections?.find(matches)
  const next = steps.slice()
  next[index] = {
    ...step,
    corrections: [
      ...(step.corrections ?? []).filter((item) => !matches(item)),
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
  const unresolved = preview.issues.find((item) => item.step === issue.step && matches(item))
  if (unresolved) throw new Error(unresolved.message)
  return { steps: next, preview }
}
