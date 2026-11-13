import { makeMetricReports } from './report-metrics.ts'
import {
  hoursExplanation,
} from '../attendance-report-labels.ts'
import { attendanceExportTables } from './export-layout.ts'
import type { Cell } from '../spreadsheet.ts'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  DayResult,
  DayStatus,
} from './types.ts'
import { attendanceLabel, leaveTypes, statusLabels } from './types.ts'
import { sessionStatusText, sessionSymbol } from './sessions.ts'
import { dayCountHeaders, dayCountRows } from './day-counts.ts'
import { hours, monthDates, showTime } from './time.ts'
export function statusText(day: DayResult, w: AttendanceWorkspace): string {
  return day.statuses.map((s) => w.symbols[s]).join('/')
}
export function makeAttendanceReports(
  source: AttendanceSource,
  results: DayResult[],
  month: string,
  w: AttendanceWorkspace
) {
  const dates = monthDates(month)
  const sessionLabels = w.rules.mode === 'four' ? ['上午', '下午'] : ['全天']
  const detailRows: Cell[][] = [
    [
      '工号',
      '姓名',
      '部门',
      '日期',
      '状态',
      '应出勤小时',
      '打卡确认工时小时',
      '休假合计小时',
      '登记旷工小时',
      '有据加班小时',
      '迟到分钟',
      '早退分钟',
      '待核对',
      '上午上班卡',
      '上午下班卡',
      '下午上班卡',
      '下午下班卡',
      '问题',
      '原始打卡及来源',
      '补充说明',
      '因公外出小时',
      '认可工作合计小时',
      ...leaveTypes.map((type) =>
        type === '请假' ? '一般请假小时' : type + '小时'
      ),
      '休息日天数',
      ...sessionLabels.flatMap((label) => [
        label + '状态',
        label + '打卡确认小时',
        label + '因公外出小时',
        label + '休假小时',
        label + '认可工作小时',
        label + '待核对',
      ]),
    ],
    ...results.map((d) => {
      const e = source.employees.find((e) => e.id === d.employee)!
      return [
        e.id,
        e.name,
        e.department,
        d.date,
        d.statuses.map(attendanceLabel).join('/'),
        hours(d.expectedSeconds),
        hours(d.workedSeconds),
        hours(d.leaveSeconds),
        hours(d.absenceSeconds - d.leaveSeconds),
        hours(d.overtimeSeconds),
        Math.round((d.lateSeconds / 60) * 100) / 100,
        Math.round((d.earlySeconds / 60) * 100) / 100,
        d.pending ? '待核对' : '已计算',
        ...d.selected.map((p) =>
          p ? showTime(p.seconds) + ' [' + p.cell + ']' : ''
        ),
        d.issues.join('；'),
        d.punches
          .map((p) => showTime(p.seconds) + ' [' + p.cell + ']')
          .join('；'),
        d.notes
          .map(
            (n) =>
              attendanceLabel(n.type) +
              ' ' +
              n.start +
              '—' +
              n.end +
              ' ' +
              n.reason
          )
          .join('；'),
        hours(d.businessSeconds),
        hours(d.recognizedSeconds),
        ...leaveTypes.map((type) => hours(d.leaveByTypeSeconds[type])),
        d.rest ? 1 : 0,
        ...d.sessions.flatMap((session) => [
          sessionStatusText(session),
          session.issues.some((issue) => issue !== '半天天数待确认') ? '待核对' : hours(session.workedSeconds),
          hours(session.businessSeconds),
          hours(session.leaveSeconds),
          hours(session.recognizedSeconds),
          session.pending ? '待核对' : '已计算',
        ]),
      ]
    }),
  ]
  const summaries = source.employees.map((e) => {
    const days = results.filter((d) => d.employee === e.id),
      sum = (
        key:
          | 'expectedSeconds'
          | 'workedSeconds'
          | 'leaveSeconds'
          | 'absenceSeconds'
          | 'overtimeSeconds'
          | 'lateSeconds'
          | 'earlySeconds'
      ) => days.reduce((a, d) => a + d[key], 0)
    return [
      e.id,
      e.name,
      e.department,
      hours(sum('expectedSeconds')),
      hours(sum('workedSeconds')),
      hours(sum('leaveSeconds')),
      hours(sum('absenceSeconds') - sum('leaveSeconds')),
      hours(sum('overtimeSeconds')),
      Math.round((sum('lateSeconds') / 60) * 100) / 100,
      Math.round((sum('earlySeconds') / 60) * 100) / 100,
      days.filter((d) => d.pending).length,
      days.some((d) => d.pending) ? '汇总未完整' : '已计算',
      hours(days.reduce((s, d) => s + d.businessSeconds, 0)),
      hours(days.reduce((s, d) => s + d.recognizedSeconds, 0)),
      ...leaveTypes.map((type) =>
        hours(days.reduce((s, d) => s + d.leaveByTypeSeconds[type], 0))
      ),
      days.filter((d) => d.rest).length,
      ...dayCountRows(days, w),
    ] as Cell[]
  })
  const totals: Cell[] = [
    '总计',
    '',
    '',
    ...Array.from({ length: 8 }, (_, i) => {
      const key = (
        [
          'expectedSeconds',
          'workedSeconds',
          'leaveSeconds',
          'absenceSeconds',
          'overtimeSeconds',
          'lateSeconds',
          'earlySeconds',
          'pending',
        ] as const
      )[i]
      if (key === 'pending') return results.filter((d) => d.pending).length
      let s = results.reduce((a, d) => a + d[key], 0)
      if (key === 'absenceSeconds')
        s -= results.reduce((a, d) => a + d.leaveSeconds, 0)
      return key === 'lateSeconds' || key === 'earlySeconds'
        ? Math.round((s / 60) * 100) / 100
        : hours(s)
    }),
    results.some((d) => d.pending) ? '汇总未完整' : '已计算',
    hours(results.reduce((s, d) => s + d.businessSeconds, 0)),
    hours(results.reduce((s, d) => s + d.recognizedSeconds, 0)),
    ...leaveTypes.map((type) =>
      hours(results.reduce((s, d) => s + d.leaveByTypeSeconds[type], 0))
    ),
    results.filter((d) => d.rest).length,
    ...dayCountRows(results, w),
  ]
  const summaryRows: Cell[][] = [
    [
      '工号',
      '姓名',
      '部门',
      '应出勤小时',
      '打卡确认工时小时',
      '休假合计小时',
      '登记旷工小时',
      '有据加班小时',
      '迟到分钟',
      '早退分钟',
      '待核对天数',
      '完整性',
      '因公外出小时',
      '认可工作合计小时',
      ...leaveTypes.map((type) =>
        type === '请假' ? '一般请假小时' : type + '小时'
      ),
      '休息日天数',
      ...dayCountHeaders,
    ],
    ...summaries,
    totals,
  ]
  const byDay = new Map(results.map((d) => [d.employee + '|' + d.date, d]))
  const monthlyRows: Cell[][] = [
    ['工号', '姓名', '部门', '时段', ...dates],
    ...source.employees.flatMap((e) =>
      sessionLabels.map((label, index) => [
        e.id,
        e.name,
        e.department,
        label,
        ...dates.map((date) =>
          sessionSymbol(
            byDay.get(e.id + '|' + date)!.sessions[index],
            w.symbols
          )
        ),
      ])
    ),
  ]
  const dayRows: Cell[][] = [
    ['工号', '姓名', '部门', ...dayCountHeaders, '待核对天数'],
    ...summaries.map((row) => [row[0], row[1], row[2], ...row.slice(-dayCountHeaders.length), row[10]]),
    ['总计', '', '', ...dayCountRows(results, w), results.filter((d) => d.pending).length],
  ]
  const draft = results.some((d) => d.pending) || dayCountRows(results, w).at(-1)! > 0
  const metadata: Cell[][] = [
    [
      'JX 考勤报表',
      month,
      draft ? '核对稿：含待核对事项' : '计算结果：请按本单位流程复核',
    ],
    ['口径', hoursExplanation],
    [
      '迟到口径',
      w.rules.lateMode === 'scheduled'
        ? '从规定时间计算'
        : '仅计算超出宽限部分',
      '早退口径',
      w.rules.earlyMode === 'scheduled'
        ? '从规定时间计算'
        : '仅计算超出宽限部分',
    ],
    [
      '时段说明',
      '四次打卡按上午、下午分别核对；两次打卡按全天展示；* 表示部分时段登记；待核对天数按日期去重，不按时段累加；缺卡时段不是已确认零工时。',
    ],
    ['中午最小间隔分钟', w.rules.gapMinutes, '宽限分钟', w.rules.graceMinutes],
    ['规则快照', JSON.stringify(w.rules)],
    [
      '符号图例',
      ...statusLabels.map((s) => w.symbols[s] + ' = ' + attendanceLabel(s)),
    ],
    [
      '说明',
      '不计算薪资；确认休息不增加工时；已确认的休假或因公外出仅调整该员工对应半天，其余沿用日历；历史“外出”按因公外出解释，须复核；有待核对事项的汇总未完整。',
    ],
  ]
  const metrics = makeMetricReports(source, results, month, w)
  for (const row of summaryRows.slice(1, -1)) row[3] = metrics.hourMetrics.rows.find(r => r.id === row[0])!.expected
  summaryRows.at(-1)![3] = metrics.hourMetrics.total.expected
  const reportSheets = attendanceExportTables({ metadata, month, source, w, monthlyRows, summaryRows, detailRows, dayRows, metrics })
  return { detailRows, summaryRows, monthlyRows, reportSheets, dayRows, draft, ...metrics }
}
export function statusTone(statuses: DayStatus[]): string {
  return statuses.includes('待核对')
    ? 'pending'
    : statuses.includes('迟到') || statuses.includes('早退')
      ? 'exception'
      : statuses.some((s) =>
            ['请假', '年假', '病假', '调休', '事假', '其他假'].includes(s)
          )
        ? 'leave'
        : statuses.includes('休息')
          ? 'rest'
          : 'normal'
}
