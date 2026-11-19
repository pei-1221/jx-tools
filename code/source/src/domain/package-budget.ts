import type { ProjectSnapshot } from './project.ts'
import { checkFileSize, checkTableShape, limits } from './resource-limits.ts'

/** Import-only guard. Existing locally saved projects can always attempt a backup. */
/** 检查项目包大小及其内部数据规模。 */
export function checkPackageBudget(project: ProjectSnapshot) {
  checkFileSize(project.bytes.length)
  if (project.version === 1) return
  for (const source of project.sources ?? []) checkFileSize(source.bytes.length)
  const budgets = new Map<string, { sheets: number; cells: number }>()
  for (const data of project.versions) {
    let width = 0
    for (const row of data.rows) {
      width = Math.max(width, row.length)
      for (const cell of row) if (typeof cell === 'string' && cell.length > limits.textLength)
        throw new Error('项目包单元格文本超过 32,767 字符上限。')
    }
    if (data.kind !== 'source') continue
    const cells = checkTableShape(data.rows.length, width, data.sheetName)
    const key = data.sourceId ?? 'legacy'
    const budget = budgets.get(key) ?? { sheets: 0, cells: 0 }
    budget.sheets++; budget.cells += cells; budgets.set(key, budget)
    if (budget.sheets > limits.sheets || budget.cells > limits.cells)
      throw new Error('项目包中的原始文件超过 13 张表或 200 万单元格上限。')
  }
}
