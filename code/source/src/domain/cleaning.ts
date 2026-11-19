type Remark = string | null | undefined

/** Returns zero-based data row indexes. The input values and rows are preserved. */
/** 找出指定备注列为空的记录位置。 */
export function findEmptyRemarkRows(remarks: readonly Remark[]): number[] {
  return remarks.flatMap(/* 展开 remarks 中的每一项，按remark等于null或remark等于“”选择对应结果。 */ (remark, index) => remark == null || remark === '' ? [index] : [])
}

/** D0 样例流程：修剪「名称」的普通首尾空格，再按整行去重。 */
export function cleanD0Rows<T>(rows: T[][], nameColumn: number): T[][] {
  if (!rows.length) return []
  const seen = new Set<string>()
  return [rows[0], ...rows.slice(1).flatMap(/* 依所选清洗条件逐条保留或移除数据行。 */ row => {
    const value = row[nameColumn]
    const cleaned = row.map(/* 转换 行 中的每一项，按索引等于nameColumn且typeof value等于“string”选择对应结果。 */ (cell, index) =>
      index === nameColumn && typeof value === 'string'
        ? value.replace(/^ +| +$/g, '') as T
        : cell)
    const key = JSON.stringify(cleaned)
    if (seen.has(key)) return []
    seen.add(key)
    return [cleaned]
  })]
}
