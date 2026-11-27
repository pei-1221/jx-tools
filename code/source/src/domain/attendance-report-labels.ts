/** Public headings shared by on-screen reports and the exported workbook. */
/** 将考勤字段转换为报表标题。 */
export function attendanceHeading(value: unknown): string {
  const label = String(value ?? '')
  const headings: Record<string, string> = {
    应出勤小时: '应出勤(h)',
    打卡确认工时小时: '打卡记录工时(h)',
    因公外出小时: '因公外出(h)',
    认可工作合计小时: '认可工时(h)',
    休假合计小时: '休假合计(h)',
  }
  if (headings[label]) return headings[label]
  return label
    .replace('打卡确认小时', '打卡记录工时(h)')
    .replace('认可工作小时', '认可工时(h)')
    .replace('休假小时', '休假合计(h)')
}
export const hoursExplanation =
  '打卡记录工时：有效打卡覆盖的班次内时段。因公外出：按登记与班次交集计入，不与打卡重复。认可工时＝打卡记录工时＋因公外出；各类休假分别列示，待核对部分不自动补满。应出勤沿用日历，已确认的人工调整仅作用于对应员工和半天；各合计按原始秒数累加后换算小时，不计算薪资。'

/** Hour reports omit day metrics without changing the shared calculated rows. */
/** 根据工时报表的字段选择计算列索引。 */
export function hourReportColumnIndices(headers: unknown[]): number[] {
  return headers.flatMap(/* 展开 headers 中的每一项，按/天数$/.test(String(heading))选择对应结果。 */ (heading, i) => /天数$/.test(String(heading)) ? [] : [i])
}
