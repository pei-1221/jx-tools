import { useState } from 'react'
import type { TableFormat } from './domain/spreadsheet'

/** 展示表格导出操作及进行状态。 */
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
        onChange={/* 输入或选择改变时，更新format。 */ (event) => setFormat(event.target.value as TableFormat)}
      >
        <option value="xlsx">XLSX</option>
        <option value="csv">CSV</option>
      </select>
      <button type="button" disabled={disabled} onClick={/* 点击时，通知调用方执行 onExport。 */ () => onExport(format)}>
        {label} {format.toUpperCase()}
      </button>
    </div>
  )
}
