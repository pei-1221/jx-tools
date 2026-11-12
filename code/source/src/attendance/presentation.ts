import { hourReportColumnIndices } from '../domain/attendance-report-labels.ts'
import { attendanceLabel } from '../domain/attendance-workbench/types.ts'
import { hours } from '../domain/attendance-workbench/time.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import type { DayResult } from '../domain/attendance-workbench/types.ts'

// Display only: no attendance decisions, duration changes or export mutations.
export function needsRestReview(day: DayResult): boolean {
  return day.rest && day.issues.includes('休息日有打卡，待人工审核')
}

export function dayDisplayStatus(day: DayResult): string {
  if (!needsRestReview(day))
    return day.statuses.map(attendanceLabel).join(' / ')
  return [
    '休息日有卡待审核',
    ...day.statuses
      .filter((s) => s !== '休息' && s !== '待核对')
      .map(attendanceLabel),
  ].join(' / ')
}

export function compactDailyHours(
  detailRows: Cell[][],
  days: DayResult[]
): Cell[][] {
  const byDate = new Map(days.map((day) => [day.date, day]))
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
          '请假(h)',
          '认可工时(h)',
        ]
      : [
          '日期',
          '全天状态',
          '打卡记录工时(h)',
          '因公外出(h)',
          '请假(h)',
          '认可工时(h)',
        ],
    ...detailRows
      .slice(1)
      .filter((row) => byDate.has(String(row[3])))
      .map((row) => {
        const day = byDate.get(String(row[3]))!
        return [
          row[3],
          ...day.sessions.flatMap((session) => [
            session.statuses.map(attendanceLabel).join('/'),
            session.issues.some((issue) => issue !== '半天天数待确认') ? '待核对' : hours(session.workedSeconds),
          ]),
          hours(day.businessSeconds),
          hours(day.leaveSeconds),
          String(hours(day.recognizedSeconds)) + (day.pending ? ' *' : ''),
        ]
      }),
  ]
}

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
      ].map((heading) => header.indexOf(heading))
}
export { attendanceHeading as summaryHeading } from '../domain/attendance-report-labels.ts'
