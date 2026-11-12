type Remark = string | null | undefined

/** Returns zero-based data row indexes. The input values and rows are preserved. */
export function findEmptyRemarkRows(remarks: readonly Remark[]): number[] {
  return remarks.flatMap((remark, index) => remark == null || remark === '' ? [index] : [])
}

/** D0 样例流程：修剪「名称」的普通首尾空格，再按整行去重。 */
export function cleanD0Rows<T>(rows: T[][], nameColumn: number): T[][] {
  if (!rows.length) return []
  const seen = new Set<string>()
  return [rows[0], ...rows.slice(1).flatMap(row => {
    const value = row[nameColumn]
    const cleaned = row.map((cell, index) =>
      index === nameColumn && typeof value === 'string'
        ? value.replace(/^ +| +$/g, '') as T
        : cell)
    const key = JSON.stringify(cleaned)
    if (seen.has(key)) return []
    seen.add(key)
    return [cleaned]
  })]
}
