import type { Cell, ExportTable, TableFormat } from '../domain/spreadsheet'
import type { Inputs, Outputs } from '../workers/tasks'
import { measured } from '../operations/client'

export function saveDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url; link.download = name; link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

type Task = <K extends keyof Inputs>(kind: K, input: Inputs[K]) => Promise<Outputs[K]>
export function fileDownloads(task: Task) {
  async function rows(rows: Cell[][], sheet: string, name: string, format: TableFormat) {
    return measured('export', async () => {
    const bytes = await task('export', { rows, name: sheet, format })
    saveDownload(new Blob([Uint8Array.from(bytes)], { type: format === 'csv' ? 'text/csv;charset=utf-8' :
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name.replace(/\.xlsx$/, '.' + format))
    })
  }
  async function tables(tables: ExportTable[], name: string) {
    return measured('export', async () => {
    const bytes = await task('exportTables', { tables })
    saveDownload(new Blob([Uint8Array.from(bytes)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name)
    })
  }
  return { rows, tables }
}
