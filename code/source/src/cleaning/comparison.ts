import { dataRows } from '../domain/project.ts'
import type { DataVersion } from '../domain/project.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import type { CleaningPreview } from './engine.ts'
import type { CleaningIssue } from './types.ts'

/** Keep engine input identities when deletion has changed the displayed row numbers. */
/** 为预览行建立查找索引。 */
export function indexPreviewRows(inputCount: number, preview: CleaningPreview) {
  const deleted = new Set(
    preview.changes.filter(/* 保留满足“列等于-1”的记录。 */ (change) => change.column === -1).map(/* 收集整行删除操作对应的输入行，用于新旧版本对齐。 */ (change) => change.inputRow)
  )
  const rows = new Map<number, Cell[]>()
  let resultIndex = 1
  for (let inputRow = 1; inputRow <= inputCount; inputRow++) {
    if (!deleted.has(inputRow)) {
      const record = preview.rows[resultIndex++]
      if (!record) throw new Error('预览来源行不完整，请重新预览。')
      rows.set(inputRow, record)
    }
  }
  if (resultIndex !== preview.rows.length) throw new Error('预览行数与来源记录不一致，请重新预览。')
  return rows
}

/** 为已保存结果的行建立查找索引。 */
function indexSavedRows(input: DataVersion, saved: DataVersion, savedPreview?: CleaningPreview) {
  if (saved.parentId && saved.parentId !== input.id)
    throw new Error('上次清洗结果与当前输入不一致，请重新选择输入。')

  const sourceIndex = new Map<number, number>()
  const repeatedSources = new Set<number>()
  input.sourceRows.forEach(/* 建立输入版本中的行来源索引。 */ (source, offset) => {
    if (sourceIndex.has(source)) repeatedSources.add(source)
    sourceIndex.set(source, offset + 1)
  })
  const savedRows = dataRows(saved)
  const records = new Map<number, Cell[]>()
  saved.sourceRows.forEach(/* 建立保存版本的源行位置，供前后结果对应。 */ (source, offset) => {
    const inputRow = sourceIndex.get(source)
    if (source && inputRow && !repeatedSources.has(source) && savedRows[offset + 1])
      records.set(inputRow, savedRows[offset + 1])
  })
  if (records.size === savedRows.length - 1) return records

  // Some derived versions have zero or repeated source numbers. Only trust replayed
  // input positions when the replay exactly reproduces the saved values and shape.
  const matchesReplay =
    savedPreview &&
    savedRows.length === savedPreview.rows.length &&
    savedRows.every(
      /** 定位输入行对应的原始数据及其展示位置。 */
      (row, index) =>
        row.length === savedPreview.rows[index].length &&
        row.every(/* 检查每项是否满足“cell等于savedPreview.rows[index][column]”的记录。 */ (cell, column) => cell === savedPreview.rows[index][column])
    )
  if (!matchesReplay)
    throw new Error('无法确认上次结果的来源行，请选择上次清洗结果作为输入后重试。')
  return indexPreviewRows(dataRows(input).length - 1, savedPreview)
}

/** 关联源行和处理后行，计算供用户核对的差异。 */
export function compareCleaningPreview(
  input: DataVersion,
  preview: CleaningPreview,
  saved?: DataVersion,
  savedPreview?: CleaningPreview
) {
  const original = dataRows(input)
  const beforeHeaders = (saved ? dataRows(saved) : original)[0] ?? []
  const afterHeaders = preview.rows[0] ?? []
  const beforeRows = saved
    ? indexSavedRows(input, saved, savedPreview)
    : new Map(original.slice(1).map(/* 没有独立源行映射时，使用当前表头以下的顺序行号。 */ (row, offset) => [offset + 1, row]))
  const afterRows = indexPreviewRows(original.length - 1, preview)
  const issuesByRow = new Map<number, Map<number, CleaningIssue[]>>()
  const issues = preview.issues.filter(
    /** 保留满足“beforeRows包含inputRow或afterRows包含inputRow”的记录。 */
    (issue) => beforeRows.has(issue.inputRow) || afterRows.has(issue.inputRow)
  )
  for (const issue of issues) {
    const cells = issuesByRow.get(issue.inputRow) ?? new Map<number, CleaningIssue[]>()
    const entries = cells.get(issue.column) ?? []
    entries.push(issue)
    cells.set(issue.column, entries)
    issuesByRow.set(issue.inputRow, cells)
  }

  const allRows = original.slice(1).flatMap(/* 把保留和删除的输入行都纳入对比，避免漏掉消失的数据。 */ (_, offset) => {
    const inputIndex = offset + 1
    const cells = beforeRows.get(inputIndex)
    const result = afterRows.get(inputIndex)
    if (!cells && !result) return []
    const changed = new Set<number>()
    if (!result) {
      changed.add(-1)
    } else {
      for (let column = 0; column < Math.max(beforeHeaders.length, afterHeaders.length); column++) {
        if (
          !cells ||
          column >= beforeHeaders.length ||
          column >= afterHeaders.length ||
          (cells[column] ?? null) !== (result[column] ?? null)
        )
          changed.add(column)
      }
    }
    return [
      {
        inputIndex,
        sourceRow: input.sourceRows[offset],
        cells,
        result,
        changed,
        issues: issuesByRow.get(inputIndex),
      },
    ]
  })
  return {
    hasSavedResult: !!saved,
    beforeHeaders,
    afterHeaders,
    allRows,
    changedRows: allRows.filter(/* 保留满足“size大于0”的记录。 */ (row) => row.changed.size > 0),
    issueRows: allRows.filter(/* 保留满足“行的问题”的记录。 */ (row) => row.issues),
    unchangedCount: allRows.filter(/* 保留满足“size等于0”的记录。 */ (row) => row.changed.size === 0).length,
    removedRows: allRows.filter(/* 保留满足“不满足“行的结果””的记录。 */ (row) => !row.result).length,
    addedRows: allRows.filter(/* 保留满足“不满足“cells””的记录。 */ (row) => !row.cells).length,
    issues,
  }
}

export type CleaningComparisonData = ReturnType<typeof compareCleaningPreview>

/** 将已核对问题与待处理问题分开。 */
export function separateReviewedIssues(
  preview: CleaningComparisonData,
  lookup: (issue: CleaningIssue, displayed: Cell) => { key: string; batch: string | null } | undefined
) {
  const reviewed = new Map<CleaningIssue, { key: string; batch: string | null }>()
  type ReviewRow = CleaningComparisonData['allRows'][number] & {
    reviewed?: Map<number, CleaningIssue[]>
  }
  const allRows = preview.allRows.map(/* 在预览行上合并当前核对标记，保留原始问题清单。 */ (row): ReviewRow => {
    if (!row.result || !row.issues) return row
    const pending = new Map<number, CleaningIssue[]>()
    const retained = new Map<number, CleaningIssue[]>()
    for (const [column, issues] of row.issues) {
      for (const issue of issues) {
        const entry = lookup(issue, row.result[column] ?? null)
        const bucket = entry ? retained : pending
        const entries = bucket.get(column) ?? []
        entries.push(issue)
        bucket.set(column, entries)
        if (entry) reviewed.set(issue, entry)
      }
    }
    if (!retained.size) return row
    return {
      ...row,
      issues: pending.size ? pending : undefined,
      reviewed: retained.size ? retained : undefined,
    }
  })
  return {
    ...preview,
    allRows,
    changedRows: allRows.filter(/* 保留满足“size大于0”的记录。 */ (row) => row.changed.size > 0),
    issueRows: allRows.filter(/* 保留满足“行的问题”的记录。 */ (row) => row.issues),
    issues: preview.issues.filter(/* 保留满足“不满足“reviewed包含issue””的记录。 */ (issue) => !reviewed.has(issue)),
    reviewed,
    reviewedRows: allRows.filter(/* 保留满足“reviewed”的记录。 */ (row) => row.reviewed),
  }
}

export type CleaningReviewPreview = ReturnType<typeof separateReviewedIssues>
