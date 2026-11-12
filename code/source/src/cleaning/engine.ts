import { dataRows } from '../domain/project.ts'
import type { DataVersion } from '../domain/project.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import type { CleaningStep, CleaningIssue, CleaningChange } from './types.ts'
import { validateCleaningSteps } from './validation.ts'
import { convertCell } from './conversions.ts'
export type CleaningPreview = {
  rows: Cell[][]
  sourceRows: number[]
  issues: CleaningIssue[]
  changes: CleaningChange[]
  changedRows: number
  removedRows: number
}
export function runCleaning(input: DataVersion, steps: CleaningStep[], verifyCorrections = false): CleaningPreview {
  const original = dataRows(input),
    width = original[0]?.length ?? 0
  if (!width) throw new Error('工作表为空，请选择包含表头的数据。')
  validateCleaningSteps(steps, width, original.length - 1)
  let records = original.slice(1).map((row, index) => ({
    cells: Array.from({ length: width }, (_, c) => row[c] ?? null),
    source: input.sourceRows[index],
    original: index,
  }))
  const issues: CleaningIssue[] = [],
    marks = new Map<number, string>()
  steps.forEach((step, stepIndex) => {
    if (step.operation === 'removeEmptyRows') {
      records = records.filter(
        (record) => !record.cells.every((cell) => cell === null || cell === '')
      )
      return
    }
    if (step.operation === 'deduplicate' || step.operation === 'markDuplicates') {
      const seen = new Set<string>(),
        counts = new Map<string, number>()
      const key = (cells: Cell[]) => JSON.stringify(step.columns.map((c) => cells[c]))
      for (const record of records)
        counts.set(key(record.cells), (counts.get(key(record.cells)) ?? 0) + 1)
      if (step.operation === 'markDuplicates') {
        for (const record of records)
          if (counts.get(key(record.cells))! > 1) marks.set(record.original, '重复记录（保留）')
      } else {
        const reverse = step.keep === 'last'
        if (reverse) records.reverse()
        records = records.filter((record) => {
          const value = key(record.cells)
          if (seen.has(value)) return false
          seen.add(value)
          return true
        })
        if (reverse) records.reverse()
      }
      return
    }
    const corrections = new Map(
      step.corrections?.map((correction) => [
        correction.inputRow + ':' + correction.column,
        correction,
      ])
    )
    if ((verifyCorrections || step.operation === 'manualCorrection') && corrections.size) {
      const recordsByRow = new Map(records.map((record) => [record.original + 1, record]))
      for (const correction of corrections.values()) {
        const record = recordsByRow.get(correction.inputRow)
        if (!record || record.cells[correction.column] !== correction.original)
          throw new Error('第 ' + (stepIndex + 1) + ' 步的人工修正原值或所在行已变化，请编辑该步骤并重新核对。')
      }
    }
    for (const record of records)
      for (const column of step.columns) {
        try {
          const cell = record.cells[column]
          const correction = corrections.size
            ? corrections.get(record.original + 1 + ':' + column)
            : undefined
          if (correction && correction.original !== cell)
            throw new Error('人工修改的原值已变化，请重新核对')
          const value =
            correction && step.operation === 'round'
              ? convertCell(correction.value, { ...step, operation: 'number' }, input.date1904)
              : (correction?.value ?? cell)
          const converted = convertCell(value, step, input.date1904)
          if (!step.checkOnly || correction) record.cells[column] = converted
        } catch (cause) {
          issues.push({
            row: record.source,
            inputRow: record.original + 1,
            column,
            step: stepIndex + 1,
            original: record.cells[column],
            message: cause instanceof Error ? cause.message : '转换失败，原值保留',
          })
        }
      }
  })
  const changes: CleaningChange[] = [],
    changed = new Set<number>(),
    retained = new Set(records.map((record) => record.original))
  for (const record of records) {
    for (let column = 0; column < width; column++) {
      const before = original[record.original + 1][column] ?? null,
        after = record.cells[column]
      if (before !== after) {
        changed.add(record.original)
        changes.push({
          row: record.source,
          inputRow: record.original + 1,
          column,
          before,
          after,
          message:
            typeof before === 'string' && typeof after === 'number' ? '文本 → 数字' : '已变更',
        })
      }
    }
    if (marks.has(record.original)) {
      changed.add(record.original)
      changes.push({
        row: record.source,
        inputRow: record.original + 1,
        column: width,
        before: null,
        after: '重复',
        message: marks.get(record.original)!,
      })
    }
  }
  original.slice(1).forEach((_, index) => {
    if (!retained.has(index)) {
      changed.add(index)
      changes.push({
        row: input.sourceRows[index],
        inputRow: index + 1,
        column: -1,
        before: null,
        after: null,
        message: '删除记录',
      })
    }
  })
  const marked = steps.some((step) => step.operation === 'markDuplicates')
  let markHeading = '重复标记'
  while (original[0]?.includes(markHeading)) markHeading += '（清洗）'
  return {
    rows: [
      [...(original[0] ?? []), ...(marked ? [markHeading] : [])],
      ...records.map((record) => [
        ...record.cells,
        ...(marked ? [marks.has(record.original) ? '重复' : ''] : []),
      ]),
    ],
    sourceRows: records.map((record) => record.source),
    issues,
    changes,
    changedRows: changed.size,
    removedRows: original.length - 1 - records.length,
  }
}
