import { restoreCleaningSums } from '../cleaning/restore-sums.ts'
import { createProject, migrateProject } from '../domain/project.ts'
import type { Project, ProjectSnapshot, Tool } from '../domain/project.ts'
import { exportWorksheet, exportTables, worksheetDateEntries } from '../domain/spreadsheet.ts'
import type { Cell, ExportTable, TableFormat, ExportDates } from '../domain/spreadsheet.ts'
import { inspectPackage, unpackProject, packProject } from '../domain/project-package.ts'
import { validateProject } from '../domain/project-validation.ts'
import { checkFileSize } from '../domain/resource-limits.ts'
import { inspectBulk } from '../domain/attendance-bulk.ts'

export type Inputs = {
  create: { file: File; tool: Tool; mergeOwnerId?:string }
  prepare: { project: ProjectSnapshot }
  validate: { project: ProjectSnapshot }
  export: { rows: Cell[][]; name: string; format: TableFormat; dates?:ExportDates; widths?: number[] }
  exportTables: { tables: ExportTable[] }
  inspect: { file: File }
  unpack: { file: File; password?: string }
  pack: { project: ProjectSnapshot; password?: string }
  dates: { bytes: Uint8Array; name: string; sheet: string }
  bulk: { file: File; args: Parameters<typeof inspectBulk> extends [unknown, unknown, ...infer A] ? A : never }
}
export type Outputs = {
  create: Project
  prepare: ReturnType<typeof restoreCleaningSums>
  validate: boolean
  export: Uint8Array
  exportTables: Uint8Array
  inspect: ReturnType<typeof inspectPackage>
  unpack: ProjectSnapshot
  pack: string
  dates: ReturnType<typeof worksheetDateEntries>
  bulk: Awaited<ReturnType<typeof inspectBulk>>
}
export type Request = { [K in keyof Inputs]: { kind: K; input: Inputs[K] } }[keyof Inputs]

/** 按任务类型执行数据读取、处理或文件导出。 */
export async function executeTask(job: Request): Promise<Outputs[keyof Outputs]> {
  switch (job.kind) {
    case 'create': {
      checkFileSize(job.input.file.size)
      return createProject(new Uint8Array(await job.input.file.arrayBuffer()), job.input.file.name, job.input.tool, job.input.mergeOwnerId)
    }
    case 'prepare': validateProject(job.input.project); return restoreCleaningSums(migrateProject(job.input.project))
    case 'validate': validateProject(job.input.project); return true
    case 'export': return exportWorksheet(job.input.rows, job.input.name, job.input.format, job.input.dates, job.input.widths)
    case 'exportTables': return exportTables(job.input.tables)
    case 'inspect': checkFileSize(job.input.file.size, true); return inspectPackage(await job.input.file.text())
    case 'unpack': checkFileSize(job.input.file.size, true); return unpackProject(await job.input.file.text(), job.input.password)
    case 'pack': return packProject(job.input.project, job.input.password)
    case 'dates': return worksheetDateEntries(job.input.bytes, job.input.name, job.input.sheet)
    case 'bulk': {
      checkFileSize(job.input.file.size)
      return inspectBulk(new Uint8Array(await job.input.file.arrayBuffer()), job.input.file.name, ...job.input.args)
    }
  }
}
