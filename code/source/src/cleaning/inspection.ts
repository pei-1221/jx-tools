import { dataRows } from '../domain/project.ts'
import type { DataVersion } from '../domain/project.ts'
import { newStep } from './catalog.ts'
import { convertCell } from './conversions.ts'
import type { CleaningIssue, CleaningOperation, CleaningStep } from './types.ts'

const fieldRules = [
  { operation: 'date', label: '日期格式', pattern: /日期|出生年月日|生日|\bdate\b/i },
  {
    operation: 'amount',
    label: '金额格式',
    pattern: /金额|单价|总价|价格|实收|实付|\b(amount|price)\b/i,
  },
  { operation: 'phone', label: '手机号', pattern: /手机号|手机号码|手机|\b(mobile|cellphone)\b/i },
  {
    operation: 'certificate',
    label: '身份证号',
    pattern: /身份证|居民身份号码|^\s*证件号(?:码)?\s*$|\b(id[ _-]?number)\b/i,
  },
  { operation: 'email', label: '邮箱', pattern: /邮箱|电子邮件|\be[ _-]?mail\b/i },
] as const

type Finding = {
  label: string
  step: CleaningStep
  changes: number
  errors: number
}

export function inspectCleaning(
  input: DataVersion,
  required: number[],
  width: number,
  revision = '0'
) {
  const rows = dataRows(input)
  const columns = (rows[0] ?? []).slice(0, width).map((_, column) => column)
  const findings: Finding[] = [
    { label: '首尾空格', step: newStep('trim', columns), changes: 0, errors: 0 },
    { label: '整行重复', step: newStep('deduplicate', columns), changes: 0, errors: 0 },
    { label: '必填缺失', step: newStep('required', required), changes: 0, errors: 0 },
    ...fieldRules.map(({ operation, label, pattern }) => {
      const step = newStep(
        operation,
        columns.filter((column) => pattern.test(String(rows[0][column] ?? '')))
      )
      if (operation === 'amount') step.value = 'auto'
      return { label, step, changes: 0, errors: 0 }
    }),
  ]
  for (const { step } of findings) step.id = revision + '-' + step.id
  const [trim, duplicate, ...checks] = findings
  const seen = new Set<string>()
  const duplicateRows = new Set<number>()
  const flags = new Map<number, Set<number>>()
  const issues: { issue: CleaningIssue; step: CleaningStep }[] = []
  for (let row = 1; row < rows.length; row++) {
    const record = rows[row]
    const key = JSON.stringify(columns.map((column) => record[column] ?? null))
    if (seen.has(key)) {
      duplicate.changes++
      duplicateRows.add(row)
    }
    seen.add(key)
    const mark = (column: number) => {
      const cells = flags.get(row) ?? new Set()
      cells.add(column)
      flags.set(row, cells)
    }
    for (const column of columns) {
      const cell = record[column]
      if (typeof cell === 'string' && convertCell(cell, trim.step, input.date1904) !== cell) {
        trim.changes++
        mark(column)
      }
    }
    for (const check of checks) {
      for (const column of check.step.columns) {
        const cell = record[column] ?? null
        try {
          if (convertCell(cell, check.step, input.date1904) !== cell) {
            check.changes++
            mark(column)
          }
        } catch (cause) {
          check.errors++
          issues.push({
            issue: {
              row: input.sourceRows[row - 1],
              inputRow: row,
              column,
              step: 0,
              original: cell,
              message: cause instanceof Error ? cause.message : '转换失败，原值保留',
            },
            step: check.step,
          })
        }
      }
    }
  }
  return {
    rows,
    findings,
    flags,
    duplicateRows,
    issues,
  }
}

export type CleaningInspection = ReturnType<typeof inspectCleaning>

export function inspectionCheckStep(step: CleaningStep): CleaningStep {
  return step.operation === 'required' ? step : { ...step, checkOnly: true }
}

function ruleSettings(step: CleaningStep) {
  return JSON.stringify(
    Object.entries(step)
      .filter(([key]) => !['id', 'checkOnly', 'corrections'].includes(key))
      .sort(([a], [b]) => a.localeCompare(b))
  )
}

export function inspectionSteps(
  inspection: CleaningInspection,
  selected: CleaningOperation[],
  confirmed: CleaningStep[]
) {
  const [trim, duplicate, required, ...formatChecks] = inspection.findings
  const requiredIndex = confirmed.findIndex(
    (step) => step.operation === 'required' && ruleSettings(step) === ruleSettings(required.step)
  )
  const checks = [required, ...formatChecks]
  return [duplicate, trim, ...checks].flatMap(({ step, changes, errors }) => {
    if (changes && selected.includes(step.operation)) return [step]
    const validatesRequired = Boolean(
      required.errors &&
      step.operation !== 'required' &&
      step.operation !== 'trim' &&
      step.operation !== 'deduplicate' &&
      step.columns.some((column) => required.step.columns.includes(column))
    )
    if (!errors && !validatesRequired) return []
    const check = inspectionCheckStep(step)
    const previous = confirmed
      .slice()
      .reverse()
      .find(
        (saved) =>
          saved.operation === step.operation &&
          saved.columns.some((column) => step.columns.includes(column))
      )
    const isCovered = previous && ruleSettings(previous) === ruleSettings(check)
    const hasCorrectOrder =
      !validatesRequired ||
      (requiredIndex >= 0 && previous && confirmed.indexOf(previous) > requiredIndex)
    return isCovered && hasCorrectOrder ? [] : [check]
  })
}
