export const minColumnWidth = 56
export const maxColumnWidth = 1785

export type SavedWidths = Record<string, number>
export type WidthSettings = {
  saved?: SavedWidths
  save: (widths: SavedWidths) => void
}

/** 源列按原表列号识别，派生列按清洗工作台中的唯一字段名识别。 */
export function columnKeys(headers: string[], origins?: number[]): string[] {
  return headers.map((header, index) => {
    const origin = origins?.[index] ?? index
    return origin < 0 ? 'field:' + header : 'source:' + origin
  })
}

/** 按当前可见列顺序读取宽度，未手动调整的表继续使用浏览器或工作簿默认值。 */
export function orderedWidths(keys: string[], saved?: SavedWidths) {
  if (!saved || !keys.some(key => Object.hasOwn(saved, key))) return undefined
  return keys.map(key => Object.hasOwn(saved, key) ? saved[key] : 140)
}

/** 限定手动调整范围，并取整到 CSS 像素。 */
export function limitWidth(width: number) {
  return Math.max(minColumnWidth, Math.min(maxColumnWidth, Math.round(width)))
}
