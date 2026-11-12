import { useState } from 'react'
import type { TableFormat } from './domain/spreadsheet'

export function TableExport({
  label,
  disabled,
  onExport,
}: {
  label: string
  disabled: boolean
  onExport: (format: TableFormat) => void
}) {
  const [format, setFormat] = useState<TableFormat>('xlsx')
  return (
    <div className="export-controls">
      <select
        aria-label="导出文件格式"
        value={format}
        disabled={disabled}
        onChange={(event) => setFormat(event.target.value as TableFormat)}
      >
        <option value="xlsx">XLSX</option>
        <option value="csv">CSV</option>
      </select>
      <button type="button" disabled={disabled} onClick={() => onExport(format)}>
        {label} {format.toUpperCase()}
      </button>
    </div>
  )
}
