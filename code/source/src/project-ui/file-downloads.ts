import type { Cell, ExportTable, TableFormat, ExportDates } from '../domain/spreadsheet'
import type { Inputs, Outputs } from '../workers/tasks'

/** 通过临时对象地址下载文件并在触发后释放地址。 */
export function saveDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url; link.download = name; link.click()
  window.setTimeout(/* 浏览器开始保存后释放对象地址，避免导出文件常驻内存。 */ () => URL.revokeObjectURL(url), 1000)
}

type Task = <K extends keyof Inputs>(kind: K, input: Inputs[K]) => Promise<Outputs[K]>
/** 为当前任务执行器提供单表及多表下载方法。 */
export function fileDownloads(task: Task) {
  /** 让 Worker 导出单表，并按目标格式设置下载类型。 */
  async function rows(rows: Cell[][], sheet: string, name: string, format: TableFormat, dates?:ExportDates, widths?: number[]) {
    const bytes = await task('export', { rows, name: sheet, format, ...(dates?{dates}:{}), ...(widths && format === 'xlsx' ? {widths} : {}) })
    saveDownload(new Blob([Uint8Array.from(bytes)], { type: format === 'csv' ? 'text/csv;charset=utf-8' :
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name.replace(/\.xlsx$/, '.' + format))
  }
  /** 让 Worker 生成含多个工作表的 XLSX 文件。 */
  async function tables(tables: ExportTable[], name: string) {
    const bytes = await task('exportTables', { tables })
    saveDownload(new Blob([Uint8Array.from(bytes)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name)
  }
  return { rows, tables }
}
