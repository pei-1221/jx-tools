/** 规范报表文件名并按核对状态补充后缀。 */
export function attendanceExportName(
  name: string | undefined,
  month: string,
  draft: boolean
): string {
  let base = (name ?? `JX考勤_${month}`)
    .trim()
    .replace(/\.xlsx$/i, '')
    .trim()
  if (
    !base ||
    base.length > 150 ||
    /[<>:"/\\|?*]/.test(base) ||
    Array.from(base).some(/* 拒绝文件名中的控制字符，避免导出文件无法正常保存。 */ (c) => c.charCodeAt(0) < 32) ||
    /[. ]$/.test(base) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)
  )
    throw Error('请输入有效文件名，不能包含路径或特殊字符。')
  if (draft && !base.includes('核对稿')) base += '_核对稿'
  return base + '.xlsx'
}
