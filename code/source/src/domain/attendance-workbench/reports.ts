import {transferMatrixRows,transferMatrixCell,detailSessionLabels} from './shift-transfer.ts'
import { dayHourMetrics, makeMetricReports, refreshLegacyLeaveResults } from './report-metrics.ts'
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
import { attendanceLabel, leaveTypes, normalizeLeaveWorkspace, statusLabels } from './types.ts'
import { sessionStatusText, sessionSymbol } from './sessions.ts'
import { dayCountHeaders, dayCountRows } from './day-counts.ts'
import { hours, monthDates, showTime } from './time.ts'
/** 把状态集合整理为可读文本。 */
export function statusText(day: DayResult, w: AttendanceWorkspace): string {
  return day.statuses.map(/* 转换 statuses 中的每一项，读取w.symbols[s]。 */ (s) => w.symbols[s]).join('/')
}
/** 将逐日结果整理成考勤报表。 */
export function makeAttendanceReports(
  source: AttendanceSource,
  results: DayResult[],
  month: string,
  w: AttendanceWorkspace
) {
  w = normalizeLeaveWorkspace(w)
  results = refreshLegacyLeaveResults(source, results, month, w)
  const dates = monthDates(month)
  const sessionLabels = detailSessionLabels(results)
  const hasDateSegments = results.some(day => day.datePunches)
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
      ...leaveTypes.map(type => type + '小时'),
      '休息日天数',
      ...sessionLabels.flatMap(/* 为每个班段生成对应的打卡与状态展示列。 */ (label) => [
        label + '状态',
        label + '打卡确认小时',
        label + '因公外出小时',
        label + '休假小时',
        label + '认可工作小时',
        label + '待核对',
      ]),
      ...(hasDateSegments ? ['排休工时(h)'] : []),
    ],
    ...results.map(/* 按员工和日期展开已算好的时长、原始卡与异常，形成逐日明细。 */ (d) => {
      const e = source.employees.find(/* 查找首个满足“标识等于员工”的记录。 */ (e) => e.id === d.employee)!
      const metrics = hasDateSegments ? dayHourMetrics(d, w) : undefined
      const segmentNotes = (d.datePunches ?? []).map(({ session }) => {
        const times = session.scheduled.map(showTime).join('–')
        const evidence = session.selected.map(p => p ? showTime(p.seconds) + ' [' + p.cell + ']' : '缺卡')
        return '分段上班 ' + times + ' 采用卡 ' + evidence.join(' / ')
      })
      return [
        e.id,
        e.name,
        e.department,
        d.date,
        d.statuses.map(attendanceLabel).join('/'),
        hours(d.datePunches && metrics ? metrics.expected : d.expectedSeconds),
        hours(d.workedSeconds),
        hours(d.leaveSeconds),
        hours(d.absenceSeconds - d.leaveSeconds),
        hours(d.overtimeSeconds),
        Math.round((d.lateSeconds / 60) * 100) / 100,
        Math.round((d.earlySeconds / 60) * 100) / 100,
        d.pending ? '待核对' : '已计算',
        ...d.selected.map(/* 记录采用卡的时间和来源单元格；缺卡节点保留空白。 */ (p) =>
          p ? showTime(p.seconds) + ' [' + p.cell + ']' : ''
        ),
        d.issues.join('；'),
        d.punches
          .map(/* 转换 punches 中的每一项，合并 showTime(p.seconds) + ' [' + p.cell 和 “]”。 */ (p) => showTime(p.seconds) + ' [' + p.cell + ']')
          .join('；'),
        [...segmentNotes, ...d.notes.map(note =>
          attendanceLabel(note.type) + ' ' + note.start + '—' + note.end + ' ' + note.reason
        )].join('；'),
        hours(d.businessSeconds),
        hours(d.recognizedSeconds),
        ...leaveTypes.map(/* 转换 leaveTypes 中的每一项，把秒数换算为小时。 */ (type) => hours(d.leaveByTypeSeconds[type])),
        d.rest ? 1 : 0,
        ...d.sessions.flatMap(/* 在日明细中逐班段展开采用的卡点及结果。 */ (session) => [
          sessionStatusText(session),
          session.issues.some(/* 检查是否存在满足“issue不等于“半天天数待确认””的记录。 */ (issue) => issue !== '半天天数待确认') ? '待核对' : hours(session.workedSeconds),
          hours(session.businessSeconds),
          hours(session.leaveSeconds),
          hours(session.recognizedSeconds),
          session.pending ? '待核对' : '已计算',
        ]),
        ...Array((sessionLabels.length - d.sessions.length) * 6).fill(''),
        ...(metrics ? [hours(metrics.rest)] : []),
      ]
    }),
  ]
  const summaries = source.employees.map(/* 转换 来源的员工 中的每一项，把秒数换算为小时，累计所需数值字段。 */ (e) => {
    const days = results.filter(/* 保留满足“员工等于标识”的记录。 */ (d) => d.employee === e.id),
      sum = /* 按当前员工累计所选时长指标，保留原始秒数精度。 */ (
        key:
          | 'expectedSeconds'
          | 'workedSeconds'
          | 'leaveSeconds'
          | 'absenceSeconds'
          | 'overtimeSeconds'
          | 'lateSeconds'
          | 'earlySeconds'
      ) => days.reduce(/* 累计 各日期 中的每一项，合并 a 和 d[key]。 */ (a, d) => a + d[key], 0)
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
      days.filter(/* 只列仍需人工核对的记录。 */ (d) => d.pending).length,
      days.some(/* 检查是否至少有一笔记录尚待人工核对。 */ (d) => d.pending) ? '汇总未完整' : '已计算',
      hours(days.reduce(/* 累计 各日期 中的每一项，合并 s 和 businessSeconds。 */ (s, d) => s + d.businessSeconds, 0)),
      hours(days.reduce(/* 累计 各日期 中的每一项，合并 s 和 recognizedSeconds。 */ (s, d) => s + d.recognizedSeconds, 0)),
      ...leaveTypes.map(/* 转换 leaveTypes 中的每一项，把秒数换算为小时。 */ (type) =>
        hours(days.reduce(/* 累计 各日期 中的每一项，合并 s 和 d.leaveByTypeSeconds[type]。 */ (s, d) => s + d.leaveByTypeSeconds[type], 0))
      ),
      days.filter(/* 保留满足“休息”的记录。 */ (d) => d.rest).length,
      ...dayCountRows(days, w),
    ] as Cell[]
  })
  const totals: Cell[] = [
    '总计',
    '',
    '',
    ...Array.from({ length: 8 }, /* 从对应的明细指标生成每项汇总值。 */ (_, i) => {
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
      if (key === 'pending') return results.filter(/* 只列仍需人工核对的记录。 */ (d) => d.pending).length
      let s = results.reduce(/* 累计 results 中的每一项，合并 a 和 d[key]。 */ (a, d) => a + d[key], 0)
      if (key === 'absenceSeconds')
        s -= results.reduce(/* 累计 results 中的每一项，合并 a 和 leaveSeconds。 */ (a, d) => a + d.leaveSeconds, 0)
      return key === 'lateSeconds' || key === 'earlySeconds'
        ? Math.round((s / 60) * 100) / 100
        : hours(s)
    }),
    results.some(/* 检查是否至少有一笔记录尚待人工核对。 */ (d) => d.pending) ? '汇总未完整' : '已计算',
    hours(results.reduce(/* 累计 results 中的每一项，合并 s 和 businessSeconds。 */ (s, d) => s + d.businessSeconds, 0)),
    hours(results.reduce(/* 累计 results 中的每一项，合并 s 和 recognizedSeconds。 */ (s, d) => s + d.recognizedSeconds, 0)),
    ...leaveTypes.map(/* 转换 leaveTypes 中的每一项，把秒数换算为小时。 */ (type) =>
      hours(results.reduce(/* 累计 results 中的每一项，合并 s 和 d.leaveByTypeSeconds[type]。 */ (s, d) => s + d.leaveByTypeSeconds[type], 0))
    ),
    results.filter(/* 保留满足“休息”的记录。 */ (d) => d.rest).length,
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
      ...leaveTypes.map(type => type + '小时'),
      '休息日天数',
      ...dayCountHeaders,
    ],
    ...summaries,
    totals,
  ]
  const byDay = new Map(results.map(/* 以工号和日期索引每日结果供月表查询。 */ (d) => [d.employee + '|' + d.date, d]))
  const monthlyRows: Cell[][] = [
    ['工号', '姓名', '部门', '时段', ...dates],
    ...source.employees.flatMap(/* 展开 来源的员工 中的每一项，转换各项数据。 */ (e) =>
      transferMatrixRows(byDay,e.id,dates).map(/* 按班段展开员工行，再按日期填入相应出勤符号。 */ (label, index) => [
        e.id,
        e.name,
        e.department,
        label.label,
        ...dates.map(/* 转换 dates 中的每一项，选择班段显示所用的考勤符号。 */ (date) =>
          {const {session,empty}=transferMatrixCell(byDay.get(e.id+'|'+date)!,label,index);return session?sessionSymbol(session,w.symbols):empty}
        ),
      ])
    ),
  ]
  const dayRows: Cell[][] = [
    ['工号', '姓名', '部门', ...dayCountHeaders, '待核对天数'],
    ...summaries.map(/* 从员工汇总中取得天数统计列和待核对天数。 */ (row) => [row[0], row[1], row[2], ...row.slice(-dayCountHeaders.length), row[10]]),
    ['总计', '', '', ...dayCountRows(results, w), results.filter(/* 只列仍需人工核对的记录。 */ (d) => d.pending).length],
  ]
  const draft = results.some(/* 检查是否至少有一笔记录尚待人工核对。 */ (d) => d.pending) || dayCountRows(results, w).at(-1)! > 0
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
        ? '先扣除重叠的已准假时长，超过宽限时按净迟到时长计算'
        : '先扣除重叠的已准假时长，再计超出宽限的部分',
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
    ...(w.roster ? [['复用规则',w.roster.name],...w.roster.plan.groups.map(g=>['常规班次',g.by,g.value,JSON.stringify(g.rules)]),...w.roster.plan.adjustments.map(a=>['排班调整',a.by,a.value,a.period,a.when,a.rest?'排休':a.start??'',a.end??''])] : []),
    [
      '符号图例',
      ...statusLabels.map(/* 转换 statusLabels 中的每一项，合并 w.symbols[s] + ' = ' 和 attendanceLabel(s)。 */ (s) => w.symbols[s] + ' = ' + attendanceLabel(s)),
    ],
    [
      '说明',
      '不计算薪资；排休不增加认可工时；已确认的休假或因公外出仅调整该员工对应半天，其余沿用日历；历史“外出”按因公外出解释，须复核；有待核对事项的汇总未完整。',
    ],
  ]
  const metrics = makeMetricReports(source, results, month, w)
  for (const row of summaryRows.slice(1, -1)) row[3] = metrics.hourMetrics.rows.find(/* 查找首个满足“标识等于row[0]”的记录。 */ r => r.id === row[0])!.expected
  summaryRows.at(-1)![3] = metrics.hourMetrics.total.expected
  const reportSheets = attendanceExportTables({ metadata, month, source, w, monthlyRows, summaryRows, detailRows, dayRows, metrics })
  return { detailRows, summaryRows, monthlyRows, reportSheets, dayRows, draft, ...metrics }
}
/** 根据状态选取展示样式。 */
export function statusTone(statuses: DayStatus[]): string {
  return statuses.includes('待核对')
    ? 'pending'
    : statuses.includes('迟到') || statuses.includes('早退')
      ? 'exception'
      : statuses.some(status => leaveTypes.some(type => type === status))
        ? 'leave'
        : statuses.includes('休息')
          ? 'rest'
          : 'normal'
}
