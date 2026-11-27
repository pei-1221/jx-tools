import { hourReportColumnIndices } from '../domain/attendance-report-labels.ts'
import { attendanceLabel } from '../domain/attendance-workbench/types.ts'
import { hours } from '../domain/attendance-workbench/time.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import type { DayResult } from '../domain/attendance-workbench/types.ts'

// Display only: no attendance decisions, duration changes or export mutations.
/** 判断休息日打卡是否仍需人工核对。 */
export function needsRestReview(day: DayResult): boolean {
  return day.rest && day.issues.includes('休息日有打卡，待人工审核')
}

/** 按当天核对情况组合可读的状态文字。 */
export function dayDisplayStatus(day: DayResult): string {
  if (!needsRestReview(day))
    return day.statuses.map(attendanceLabel).join(' / ')
  return [
    '休息日有卡待审核',
    ...day.statuses
      .filter(/* 保留满足“s不等于“休息”且s不等于“待核对””的记录。 */ (s) => s !== '休息' && s !== '待核对')
      .map(attendanceLabel),
  ].join(' / ')
}

/** 把逐日结果整理为工时抽屉的紧凑行列。 */
export function compactDailyHours(
  detailRows: Cell[][],
  days: DayResult[]
): Cell[][] {
  const byDate = new Map(days.map(/* 按日期索引当前员工的计算结果，供月报逐日对照。 */ (day) => [day.date, day]))
  const four = days[0]?.sessions.length === 2
  return [
    four
      ? [
          '日期',
          '上午状态',
          '上午打卡记录工时(h)',
          '下午状态',
          '下午打卡记录工时(h)',
          '因公外出(h)',
          '休假合计(h)',
          '认可工时(h)',
        ]
      : [
          '日期',
          '全天状态',
          '打卡记录工时(h)',
          '因公外出(h)',
          '休假合计(h)',
          '认可工时(h)',
        ],
    ...detailRows
      .slice(1)
      .filter(/* 保留满足“byDate包含String(row[3])”的记录。 */ (row) => byDate.has(String(row[3])))
      .map(/* 将原始报表行转换成当前表格选定的显示内容。 */ (row) => {
        const day = byDate.get(String(row[3]))!
        return [
          row[3],
          ...day.sessions.flatMap(/* 分别提取每个班段的上下班节点和状态。 */ (session) => [
            session.statuses.map(attendanceLabel).join('/'),
            session.issues.some(/* 检查是否存在满足“issue不等于“半天天数待确认””的记录。 */ (issue) => issue !== '半天天数待确认') ? '待核对' : hours(session.workedSeconds),
          ]),
          hours(day.businessSeconds),
          hours(day.leaveSeconds),
          String(hours(day.recognizedSeconds)) + (day.pending ? ' *' : ''),
        ]
      }),
  ]
}

/** 生成概要表应展示的列索引。 */
export function summaryColumnIndices(
  header: Cell[],
  expanded = false
): number[] {
  return expanded
    ? hourReportColumnIndices(header)
    : [
        '工号',
        '姓名',
        '部门',
        '应出勤小时',
        '打卡确认工时小时',
        '因公外出小时',
        '认可工作合计小时',
        '休假合计小时',
        '完整性',
      ].map(/* 按列名查找源表位置，避免直接绑定可能变化的列号。 */ (heading) => header.indexOf(heading))
}
export { attendanceHeading as summaryHeading } from '../domain/attendance-report-labels.ts'
