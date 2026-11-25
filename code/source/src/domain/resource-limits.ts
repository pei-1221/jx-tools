export const limits = Object.freeze({
  fileBytes: 50 * 1024 * 1024,
  packageBytes: 256 * 1024 * 1024,
  inflatedBytes: 200 * 1024 * 1024,
  dataRows: 100_000,
  columns: 256,
  sheets: 13,
  cells: 2_000_000,
  textLength: 32_767,
  taskMs: 60_000,
})

/** 导入前校验文件非空并按类型施加大小上限；项目包与普通工作簿使用不同额度。 */
export function checkFileSize(size: number, projectPackage = false) {
  const max = projectPackage ? limits.packageBytes : limits.fileBytes
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('文件为空或大小无效。')
  if (size > max) throw new Error(`文件超过 ${max / 1024 / 1024} MiB 上限，请拆分后重试。`)
}

/** 检查工作表行列和单元格预算，表头另计；返回格数以便调用方累计跨表用量。 */
export function checkTableShape(rows: number, columns: number, name: string) {
  if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(columns) || rows < 0 || columns < 0)
    throw new Error('工作表范围无效。')
  if (rows > limits.dataRows + 1 || columns > limits.columns)
    throw new Error(`工作表「${name}」超过上限：100,000 条数据行（另加表头）、256 列。`)
  const cells = rows * columns
  if (cells > limits.cells) throw new Error('文件工作表范围合计超过 200 万单元格上限。')
  return cells
}
