import { dataRows } from '../domain/project.ts'
import type { DataVersion } from '../domain/project.ts'
import { indexPreviewRows } from './comparison.ts'
import type { CleaningPreview } from './engine.ts'
import { inspectionCheckStep } from './inspection.ts'
import type { CleaningInspection } from './inspection.ts'
import { reviewKey } from './reviews.ts'
import type { CleaningIssue, CleaningStep } from './types.ts'

export type AuditIssue = {
  key: string
  issue: CleaningIssue
  extraStep?: CleaningStep
}

export function cleaningAudit(
  input: DataVersion,
  current: DataVersion,
  inspection: CleaningInspection,
  saved: CleaningPreview | undefined,
  baseline: CleaningStep[],
  rowIdentity: (row: number) => number | string
): AuditIssue[] {
  if (!inspection.issues.length && !saved?.issues.length) return []

  const currentRows = dataRows(current)
  const sourceRows = saved && [...indexPreviewRows(dataRows(input).length - 1, saved).keys()]
  const savedPositions = new Map(sourceRows?.map((row, index) => [row, index + 1]))
  const records = new Map<string, AuditIssue>()
  for (const issue of saved?.issues ?? []) {
    const position = savedPositions.get(issue.inputRow)
    const step = baseline[issue.step - 1]
    if (position === undefined || !step || (currentRows[position]?.[issue.column] ?? null) !== issue.original)
      continue
    const key = reviewKey(rowIdentity(issue.inputRow), issue, step, issue.original)
    records.set(key, { key, issue })
  }
  const checkSteps = new Map<CleaningStep, CleaningStep>()
  for (const { issue, step } of inspection.issues) {
    const inputRow = sourceRows?.[issue.inputRow - 1] ?? issue.inputRow
    const key = reviewKey(rowIdentity(inputRow), issue, step, issue.original)
    if (records.has(key)) continue
    const extraStep = checkSteps.get(step) ?? inspectionCheckStep(step)
    checkSteps.set(step, extraStep)
    records.set(key, { key, issue: { ...issue, inputRow }, extraStep })
  }
  return [...records.values()].sort((a, b) =>
    a.issue.inputRow - b.issue.inputRow || a.issue.column - b.issue.column
  )
}
