import type { AttendanceSource, AttendanceWorkspace, DayResult } from './types.ts'
import { absenceTypes, leaveTypes } from './types.ts'
import { isRestDate } from './calendar.ts'
import { dayCountRows } from './day-counts.ts'
import { shiftSegments, workSegments } from './day-schedule.ts'
import { hours, intersect, length, monthDates, seconds, subtract } from './time.ts'
import type { Interval } from './time.ts'
import type { Cell } from '../spreadsheet.ts'

export type MetricColumn = { key: string; label: string; tier?: 1 | 2 | 3; parent?: string; anomaly?: boolean; defaultVisible?: boolean; help: string }
const col = (key: string, label: string, help: string, extra: Partial<MetricColumn> = {}): MetricColumn => ({ key, label, help, ...extra })
const identity = [col('id', '工号', '源表员工工号。'), col('name', '姓名', '源表员工姓名。'), col('department', '部门', '源表员工部门。')]
export const hourMetricColumns: MetricColumn[] = [
  ...identity,
  col('expected', '应出勤(h)', '规则工作日天数×每天工作时长；具体日期设置优先，按规则排除午休，不受个人休假、休息或休息日出勤改变。'),
  col('explanation', '说明', '列出一级分类合计与应出勤的差额及具体来源；相抵的增加与减少仍分别列出。不以差额倒推或补足真实工时。'),
  col('recognized', '认可工时(h)', '打卡记录工时＋因公外出，不含重复时段及另列的有据加班。', { tier: 1 }),
  col('worked', '打卡记录工时(h)', '工作日打卡认可＋休息日打卡认可；按已采用卡点覆盖的有效工作时段计算，保留真实时长。', { tier: 2, parent: 'recognized' }),
  col('weekdayWorked', '工作日打卡认可(h)', '规则日历工作日的打卡记录工时。', { tier: 3, parent: 'worked' }),
  col('restWorked', '休息日打卡认可(h)', '规则日历休息日，经确认安排后实际认可的打卡工时；休息日有卡不会自动认可。', { tier: 3, parent: 'worked' }),
  col('business', '因公外出(h)', '工作日因公外出认可＋休息日因公外出认可；按登记与有效工作时段交集计算，不与打卡重复。', { tier: 2, parent: 'recognized' }),
  col('weekdayBusiness', '工作日因公外出认可(h)', '规则日历工作日认可的因公外出工时。', { tier: 3, parent: 'business' }),
  col('restBusiness', '休息日因公外出认可(h)', '规则日历休息日，经确认安排后认可的因公外出工时。', { tier: 3, parent: 'business' }),
  col('leave', '休假合计(h)', '一般请假、年假、调休、病假、事假、其他假六项之和。', { tier: 1 }),
  ...leaveTypes.map((type, i) => col('leave' + i, (type === '请假' ? '一般请假' : type) + '(h)', '按已登记' + type + '与该员工有效工作时段的交集计算，排除午休。已确认改变个人安排的记录沿用现有审核口径。', { tier: 2, parent: 'leave' })),
  col('rest', '安排休息(h)', '仅统计规则工作时段内人工确认的休息，周末等日历休息不计入；按规则排除午休。', { tier: 1 }),
  col('absence', '登记旷工(h)', '人工登记旷工覆盖的有效工作时长；缺卡不自动认定为旷工。', { tier: 1, anomaly: true }),
  col('unknown', '未确认(h)', '因缺卡、无效取卡或依据变更等尚不能确认的应工作时段，扣除已登记安排；不直接用应出勤减认可倒算。', { tier: 1, anomaly: true }),
  col('late', '迟到(h)', '沿用现有取卡与宽限口径，将迟到秒数换算小时；缺卡时不同时认定迟到，不参与一级分类相加。', { defaultVisible: true, tier: 2, anomaly: true }),
  col('early', '早退(h)', '沿用现有取卡与宽限口径，将早退秒数换算小时；缺卡时不同时认定早退，不参与一级分类相加。', { defaultVisible: true, tier: 2, anomaly: true }),
  col('overtime', '有据加班(h)', '沿用已登记加班及实际起止打卡依据；单列，不与认可工时重复相加，休息日出勤不自动认定加班。', { defaultVisible: true, tier: 2 }),
]
export const dayMetricColumns: MetricColumn[] = [
  ...identity,
  col('expected', '应出勤天数', '按考勤规则日历的工作日计1天，休息日计0天，具体日期设置优先；个人安排不改变本列。'),
  col('explanation', '说明', '仅列出待确认、待核对、登记旷工与分类不闭合等异常；正常显示—。完整汇总在导出末列。'),
  col('attendance', '出勤天数', '打卡出勤天数＋因公外出天数。按已确认半天计0.5天，不按小时折算。', { tier: 1 }),
  col('punchDays', '打卡出勤天数', '出勤天数中除因公外出外的已确认出勤半天，包含已批准部分休息后的有效出勤。', { tier: 2, parent: 'attendance' }),
  col('business', '因公外出天数', '因公外出完整覆盖半天计0.5天，已包含在出勤天数中。', { tier: 2, parent: 'attendance' }),
  col('leave', '休假合计天数', '一般请假、年假、调休、病假、事假、其他假六项之和。', { tier: 1 }),
  ...leaveTypes.map((type, i) => col('leave' + i, (type === '请假' ? '一般请假' : type) + '天数', type + '记录完整覆盖一个半天计0.5天；混合或部分覆盖暂不强行归类。', { tier: 2, parent: 'leave' })),
  col('rest', '休息天数', '日历休息或人工安排休息，整半天无需出勤计0.5天。与工时表安排休息范围不同，不能直接乘日工时。', { tier: 1 }),
  col('absence', '登记旷工天数', '人工登记旷工完整覆盖半天计0.5天；缺卡不自动认定旷工。', { tier: 1, anomaly: true }),
  col('unknown', '待确认天数', '尚无法明确归类的半天数×0.5，归类前不再计入出勤、休假等其他分类。', { tier: 1, anomaly: true }),
  col('lateCount', '迟到次数', '按员工和日期统计；当天有已认定迟到记1次，同一天多个时段迟到只计1次。不参与天数分类相加。', { tier: 1, anomaly: true }),
  col('earlyCount', '早退次数', '按员工和日期统计；当天有已认定早退记1次，同一天多个时段早退只计1次。当天同时迟到、早退则各计1次，不参与天数分类相加。', { tier: 1, anomaly: true }),
  col('pending', '待核对天数', '当日存在待核对事项记1天；同一天多个问题去重。与待确认可能重合，不参与分类相加。', { tier: 2, anomaly: true }),
]
export function visibleMetricColumns(columns: MetricColumn[], expanded: boolean, opened: string[]): MetricColumn[] {
  return columns.filter(c => !c.tier || c.tier === 1 || c.defaultVisible || (expanded && (c.tier === 2 || opened.includes(c.parent ?? ''))))
}
export type MetricValues = Record<string, number | string>
export type MetricReport = { columns: MetricColumn[]; rows: MetricValues[]; total: MetricValues }
const span = (d: DayResult, types: readonly string[]): Interval[] => d.notes.filter(n => types.includes(n.type)).map(n => [seconds(n.start), seconds(n.end)])
export function dayHourMetrics(d: DayResult, w: AttendanceWorkspace) {
  const calendarRest = isRestDate(d.date, w.rules)
  const duty = workSegments(w.rules)
  const expected = calendarRest ? 0 : length(duty)
  const rest = calendarRest ? 0 : length(duty.flatMap(s => span(d, ['休息日确认']).map(n => intersect(s, n))))
  const unknown = shiftSegments(w).reduce((sum, s, i) => {
    if (!d.sessions[i].issues.some(issue => issue !== '半天天数待确认')) return sum
    return sum + length(d.workingIntervals.flatMap(a => subtract(intersect(a, s), span(d, absenceTypes))))
  }, 0)
  const absence = d.absenceSeconds - d.leaveSeconds
  const accounted = d.recognizedSeconds + d.leaveSeconds + absence + rest + unknown
  const difference = accounted - expected
  const remaining = calendarRest ? 0 : expected - accounted
  const reasons: string[] = []
  if (calendarRest && d.recognizedSeconds) reasons.push('休息日出勤认可' + hours(d.recognizedSeconds) + 'h')
  if (calendarRest && d.leaveSeconds) reasons.push('休息日已确认休假安排' + hours(d.leaveSeconds) + 'h')
  if (calendarRest && absence) reasons.push('休息日已确认旷工安排' + hours(absence) + 'h')
  if (calendarRest && unknown) reasons.push('休息日安排尚未确认' + hours(unknown) + 'h')
  if (remaining > 0) {
    if (d.lateSeconds) reasons.push('迟到' + hours(d.lateSeconds) + 'h')
    if (d.earlySeconds) reasons.push('早退' + hours(d.earlySeconds) + 'h')
    const other = remaining - d.lateSeconds - d.earlySeconds
    if (other > 0) reasons.push('宽限或其他未出勤时段' + hours(other) + 'h')
    if (other < 0) reasons.push('异常时长含非工作间隔，缺口实际为' + hours(remaining) + 'h')
  }
  if (!calendarRest && remaining < 0) reasons.push('分类重叠或计算差额' + hours(-remaining) + 'h')
  if (d.recognizedSeconds !== d.workedSeconds + d.businessSeconds) reasons.push('认可与打卡及外出之和不一致：计算结果异常')
  if (d.leaveSeconds !== leaveTypes.reduce((sum, type) => sum + d.leaveByTypeSeconds[type], 0)) reasons.push('休假合计与分类之和不一致：计算结果异常')
  return { expected, rest, unknown, absence, difference, reasons, calendarRest }
}
export function makeMetricReports(source: AttendanceSource, results: DayResult[], month: string, w: AttendanceWorkspace): { hourMetrics: MetricReport; dayMetrics: MetricReport } {
  const expectedDays = monthDates(month).filter(d => !isRestDate(d, w.rules)).length
  const expectedHours = expectedDays * length(workSegments(w.rules))
  const hourRaw: MetricValues[] = []
  const dayRows: MetricValues[] = []
  for (const employee of source.employees) {
    const days = results.filter(d => d.employee === employee.id)
    const raw: MetricValues = { id: employee.id, name: employee.name, department: employee.department, expected: expectedHours }
    hourMetricColumns.filter(c => !['id', 'name', 'department', 'expected', 'explanation'].includes(c.key)).forEach(c => { raw[c.key] = 0 })
    const reasons: string[] = []
    for (const d of days) {
      const m = dayHourMetrics(d, w)
      const add = (key: string, value: number) => { raw[key] = Number(raw[key]) + value }
      add('recognized', d.recognizedSeconds); add('worked', d.workedSeconds); add('business', d.businessSeconds)
      add(m.calendarRest ? 'restWorked' : 'weekdayWorked', d.workedSeconds)
      add(m.calendarRest ? 'restBusiness' : 'weekdayBusiness', d.businessSeconds)
      add('leave', d.leaveSeconds); add('absence', m.absence); add('rest', m.rest); add('unknown', m.unknown)
      add('late', d.lateSeconds); add('early', d.earlySeconds); add('overtime', d.overtimeSeconds)
      leaveTypes.forEach((type, i) => add('leave' + i, d.leaveByTypeSeconds[type]))
      if (m.reasons.length) reasons.push(d.date.slice(5) + '：' + m.reasons.join('、'))
    }
    const difference = ['recognized', 'leave', 'rest', 'absence', 'unknown'].reduce((sum, k) => sum + Number(raw[k]), 0) - expectedHours
    const lead = difference ? (difference > 0 ? '多' : '少') + hours(Math.abs(difference)) + 'h' : ''
    if (Number(raw.rest)) reasons.push('安排休息' + hours(Number(raw.rest)) + 'h')
    if (Number(raw.absence)) reasons.push('登记旷工' + hours(Number(raw.absence)) + 'h')
    if (Number(raw.unknown)) reasons.push('未确认' + hours(Number(raw.unknown)) + 'h')
    if (days.some(d => d.pending)) reasons.push('仍有待核对事项')
    if (days.length !== monthDates(month).length) reasons.push('日期结果不完整')
    raw.explanation = [lead, ...reasons].filter(Boolean).join('；') || '—'
    hourRaw.push(raw)
    const counts = dayCountRows(days, w)
    const dr: MetricValues = { id: employee.id, name: employee.name, department: employee.department, expected: expectedDays,
      attendance: counts[1], punchDays: counts[1] - counts[9], business: counts[9], leave: counts[2], rest: counts[11], absence: counts[10], unknown: counts[12] / 2, pending: days.filter(d => d.pending).length,
      lateCount: new Set(days.filter(d => d.lateSeconds > 0).map(d => d.date)).size,
      earlyCount: new Set(days.filter(d => d.earlySeconds > 0).map(d => d.date)).size }
    leaveTypes.forEach((_, i) => { dr['leave' + i] = counts[3 + i] })
    dr.explanation = dayAnomalies(dr, monthDates(month).length)
    dayRows.push(dr)
  }
  const sumRows = (columns: MetricColumn[], rows: MetricValues[]): MetricValues => Object.fromEntries(columns.map(c => [c.key, c.key === 'id' ? '总计' : rows.some(r => typeof r[c.key] === 'number') ? rows.reduce((s, r) => s + Number(r[c.key] ?? 0), 0) : '']))
  const hourTotal = sumRows(hourMetricColumns, hourRaw)
  const totalDifference = ['recognized', 'leave', 'rest', 'absence', 'unknown'].reduce((sum, key) => sum + Number(hourTotal[key]), 0) - Number(hourTotal.expected)
  hourTotal.explanation = hourRaw.every(r => r.explanation === '—') ? '—' : '合计' + (totalDifference ? (totalDifference > 0 ? '多' : '少') + hours(Math.abs(totalDifference)) + 'h' : '无净差额') + '；' + hourRaw.filter(r => r.explanation !== '—').length + '人有说明，详见员工行'
  const convert = (row: MetricValues): MetricValues => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === 'number' ? hours(v) : v]))
  const dayTotal = sumRows(dayMetricColumns, dayRows)
  dayTotal.explanation = dayAnomalies(dayTotal, monthDates(month).length * dayRows.length)
  return { hourMetrics: { columns: hourMetricColumns, rows: hourRaw.map(convert), total: convert(hourTotal) }, dayMetrics: { columns: dayMetricColumns, rows: dayRows, total: dayTotal } }
}
export function dayAnomalies(row: MetricValues, calendarDays: number): string {
  const parts = [['absence', '登记旷工'], ['unknown', '待确认'], ['pending', '待核对']].flatMap(([key, label]) => Number(row[key]) ? [label + row[key] + '天'] : [])
  const difference = ['attendance', 'leave', 'rest', 'absence', 'unknown'].reduce((sum, key) => sum + Number(row[key]), 0) - calendarDays
  if (difference) parts.unshift('分类合计' + (difference > 0 ? '多' : '少') + Math.abs(difference) + '天')
  return parts.join('；') || '—'
}
export function dayMetricExplanation(row: MetricValues): string {
  return fullMetricExplanation(row, false)
}
export function fullMetricExplanation(row: MetricValues, hour: boolean): string {
  const unit = hour ? 'h' : '天', attendance = hour ? 'recognized' : 'attendance'
  const leaves = leaveTypes.flatMap((t, i) => Number(row['leave' + i]) ? [(t === '请假' ? '一般请假' : t) + row['leave' + i] + unit] : [])
  const parts: string[] = []
  if (Number(row.expected)) parts.push('应出勤' + row.expected + unit)
  if (Number(row[attendance])) parts.push((hour ? '认可工时' : '实际出勤') + row[attendance] + unit + (Number(row.business) ? '（含因公外出' + row.business + unit + '）' : ''))
  if (Number(row.rest)) parts.push((hour ? '安排休息' : '休息') + row.rest + unit)
  if (Number(row.leave)) parts.push('休假' + row.leave + unit + (leaves.length ? '（' + leaves.join('，') + '）' : ''))
  for (const [key, label] of [['absence', '登记旷工'], ['unknown', hour ? '未确认' : '待确认'], ['pending', '待核对'], ...(hour ? [['late', '迟到'], ['early', '早退'], ['overtime', '有据加班']] : [])]) {
    if (Number(row[key])) parts.push(label + row[key] + (key === 'pending' ? '天' : unit))
  }
  return parts.join('；') + (parts.length ? '。' : '—')
}
export function metricMatrix(report: MetricReport): Cell[][] {
  const hour = report.columns.some(c => c.key === 'recognized')
  return [[...report.columns.map(c => c.label), '汇总说明'], ...[...report.rows, report.total].map(row => [...report.columns.map(c => row[c.key] ?? ''), fullMetricExplanation(row, hour)])]
}
