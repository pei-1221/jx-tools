import type { AttendanceSource, AttendanceWorkspace, DayResult } from './types.ts'
import { absenceTypes, leaveTypes } from './types.ts'
import { calculateWorkbench } from './calculate.ts'
import { resolveSchedule } from './roster.ts'
import { isRestDate } from './calendar.ts'
import { dayCountRows } from './day-counts.ts'
import { shiftSegments, workSegments } from './day-schedule.ts'
import { hours, intersect, length, monthDates, seconds, subtract } from './time.ts'
import type { Interval } from './time.ts'
import type { Cell } from '../spreadsheet.ts'

export type MetricColumn = { key: string; label: string; tier?: 1 | 2 | 3; parent?: string; anomaly?: boolean; defaultVisible?: boolean; help: string }
/** 定义报表字段及其层级信息。 */
const col = (key: string, label: string, help: string, extra: Partial<MetricColumn> = {}): MetricColumn => ({ key, label, help, ...extra })
const identity = [col('id', '工号', '源表员工工号。'), col('name', '姓名', '源表员工姓名。'), col('department', '部门', '源表员工部门。')]
export const hourMetricColumns: MetricColumn[] = [
  ...identity,
  col('expected', '应出勤(h)', '逐日累加生效班次的计划工时，按规则排除午休。按规则全天排休计0小时；原工作日补记排休、个人休假或休息日确认出勤，沿用原排班计划工时。'),
  col('explanation', '说明', '列出一级分类合计与应出勤的差额及具体来源；相抵的增加与减少仍分别列出。不以差额倒推或补足真实工时。'),
  col('recognized', '认可工时(h)', '打卡记录工时＋因公外出，不含重复时段及另列的有据加班。', { tier: 1 }),
  col('worked', '打卡记录工时(h)', '工作日打卡认可＋休息日打卡认可；按已采用卡点覆盖的有效工作时段计算，保留真实时长。', { tier: 2, parent: 'recognized' }),
  col('weekdayWorked', '工作日打卡认可(h)', '规则日历工作日的打卡记录工时。', { tier: 3, parent: 'worked' }),
  col('restWorked', '休息日打卡认可(h)', '规则日历休息日，经确认安排后实际认可的打卡工时；休息日有卡不会自动认可。', { tier: 3, parent: 'worked' }),
  col('business', '因公外出(h)', '工作日因公外出认可＋休息日因公外出认可；按登记与有效工作时段交集计算，不与打卡重复。', { tier: 2, parent: 'recognized' }),
  col('weekdayBusiness', '工作日因公外出认可(h)', '规则日历工作日认可的因公外出工时。', { tier: 3, parent: 'business' }),
  col('restBusiness', '休息日因公外出认可(h)', '规则日历休息日，经确认安排后认可的因公外出工时。', { tier: 3, parent: 'business' }),
  col('leave', '休假合计(h)', '年假、调休、病假、事假、其他假五项之和。', { tier: 1 }),
  ...leaveTypes.map(/* 转换 leaveTypes 中的每一项，定义报表字段及其层级信息。 */ (type, i) => col('leave' + (i + 1), type + '(h)', '按已登记' + type + '与该员工有效工作时段的交集计算，排除午休。已确认改变个人安排的记录沿用现有审核口径。', { tier: 2, parent: 'leave' })),
  col('rest', '排休工时(h)', '单位安排的排休只计与原班次工作时段重叠的小时，扣除午休。日历休息日及按规则全天排休的日期没有计划工时，本列计0小时。', { tier: 1 }),
  col('absence', '登记旷工(h)', '人工登记旷工覆盖的有效工作时长；缺卡不自动认定为旷工。', { tier: 1, anomaly: true }),
  col('unknown', '未确认(h)', '因缺卡、无效取卡或依据变更等尚不能确认的应工作时段，扣除已登记安排；不直接用应出勤减认可倒算。', { tier: 1, anomaly: true }),
  col('late', '迟到(h)', '沿用现有取卡与宽限口径，将迟到秒数换算小时；缺卡时不同时认定迟到，不参与一级分类相加。', { defaultVisible: true, tier: 2, anomaly: true }),
  col('early', '早退(h)', '沿用现有取卡与宽限口径，将早退秒数换算小时；缺卡时不同时认定早退，不参与一级分类相加。', { defaultVisible: true, tier: 2, anomaly: true }),
  col('overtime', '有据加班(h)', '沿用已登记加班及实际起止打卡依据；单列，不与认可工时重复相加，休息日出勤不自动认定加班。', { defaultVisible: true, tier: 2 }),
]
export const dayMetricColumns: MetricColumn[] = [
  ...identity,
  col('expected', '应出勤天数', '按生效排班统计应出勤天数。按规则全天排休计0天；原工作日补记排休或个人休假，保留原应出勤天数。'),
  col('explanation', '说明', '仅列出待确认、待核对、登记旷工与分类不闭合等异常；正常显示—。完整汇总在导出末列。'),
  col('attendance', '出勤天数', '打卡出勤天数＋因公外出天数。按已确认半天计0.5天，不按小时折算。', { tier: 1 }),
  col('punchDays', '打卡出勤天数', '出勤天数中除因公外出外的已确认出勤半天，包含在部分时段排休后核实的有效出勤。', { tier: 2, parent: 'attendance' }),
  col('business', '因公外出天数', '因公外出完整覆盖半天计0.5天，已包含在出勤天数中。', { tier: 2, parent: 'attendance' }),
  col('leave', '休假合计天数', '年假、调休、病假、事假、其他假五项之和。', { tier: 1 }),
  ...leaveTypes.map(/* 转换 leaveTypes 中的每一项，定义报表字段及其层级信息。 */ (type, i) => col('leave' + (i + 1), type + '天数', type + '记录完整覆盖一个半天计0.5天；混合或部分覆盖暂不强行归类。', { tier: 2, parent: 'leave' })),
  col('rest', '休息天数', '包含工作日历中的休息和单位安排的排休。整个半天休息计0.5天，同一半天只归类一次。调休计入休假合计。', { tier: 1 }),
  col('absence', '登记旷工天数', '人工登记旷工完整覆盖半天计0.5天；缺卡不自动认定旷工。', { tier: 1, anomaly: true }),
  col('unknown', '待确认天数', '尚无法明确归类的半天数×0.5，归类前不再计入出勤、休假等其他分类。', { tier: 1, anomaly: true }),
  col('lateCount', '迟到次数', '按员工和日期统计；当天有已认定迟到记1次，同一天多个时段迟到只计1次。不参与天数分类相加。', { tier: 1, anomaly: true }),
  col('earlyCount', '早退次数', '按员工和日期统计；当天有已认定早退记1次，同一天多个时段早退只计1次。当天同时迟到、早退则各计1次，不参与天数分类相加。', { tier: 1, anomaly: true }),
  col('pending', '待核对天数', '当日存在待核对事项记1天；同一天多个问题去重。与待确认可能重合，不参与分类相加。', { tier: 2, anomaly: true }),
]
/** 根据展开状态计算当前可见列。 */
export function visibleMetricColumns(columns: MetricColumn[], expanded: boolean, opened: string[]): MetricColumn[] {
  return columns.filter(/* 保留一级字段和默认可见字段，展开后按层级显示子列。 */ c => !c.tier || c.tier === 1 || c.defaultVisible || (expanded && (c.tier === 2 || opened.includes(c.parent ?? ''))))
}
export type MetricValues = Record<string, number | string>
export type MetricReport = { columns: MetricColumn[]; rows: MetricValues[]; total: MetricValues }
/** 按补充记录类型提取起止时间组成的区间。 */
const span = (d: DayResult, types: readonly string[]): Interval[] => d.notes.filter(/* 保留满足“types包含类型”的记录。 */ n => types.includes(n.type)).map(/* 把符合指定类型的补充登记换算为可求交集的时间区间。 */ n => [seconds(n.start), seconds(n.end)])
/** 把单日时段结果归入小时指标。 */
export function dayHourMetrics(d: DayResult, w: AttendanceWorkspace) {
  if(d.dayRules)w={...w,rules:d.dayRules}
  const calendarRest = isRestDate(d.date, w.rules)
  const duty = workSegments(w.rules)
  const expected = calendarRest ? 0 : length(duty)
  const rest = calendarRest ? 0 : length(duty.flatMap(/* 展开 duty 中的每一项，转换各项数据。 */ s => span(d, ['休息日确认']).map(/* 只计算落入当前班段的已确认休息时间。 */ n => intersect(s, n))))
  const classified = d.datePunches?.map(p=>p.session) ?? d.sessions
  const unknown = (d.datePunches || d.transferCounts?classified.map(s=>s.scheduled):shiftSegments(w)).reduce(/* 逐班段累加仍缺少充分依据的工时。 */ (sum, s, i) => {
    if (!classified[i].issues.some(/* 检查是否存在满足“issue不等于“半天天数待确认””的记录。 */ issue => issue !== '半天天数待确认')) return sum
    return sum + length(d.workingIntervals.flatMap(/* 展开 workingIntervals 中的每一项，从原时段中扣除指定区间。 */ a => subtract(intersect(a, s), span(d, absenceTypes))))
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
  if (d.leaveSeconds !== leaveTypes.reduce(/* 累计 leaveTypes 中的每一项，合并 sum 和 d.leaveByTypeSeconds[type]。 */ (sum, type) => sum + d.leaveByTypeSeconds[type], 0)) reasons.push('休假合计与分类之和不一致：计算结果异常')
  return { expected, rest, unknown, absence, difference, reasons, calendarRest }
}
/** 旧版逐日结果的待确认标记和临时调班天数均依赖原假别，只为这些旧结果按原始记录重算。 */
export function refreshLegacyLeaveResults(source: AttendanceSource, results: DayResult[], month: string, w: AttendanceWorkspace): DayResult[] {
  const legacy = results.filter(day => '请假' in day.leaveByTypeSeconds || '一般请假' in day.leaveByTypeSeconds || day.transferCounts?.length === 13)
  if (!legacy.length) return results
  const dates = [...new Set(legacy.map(day => day.date))]
  // 校验与重算需保留所有员工的登记，避免从来源里删去其他员工导致有效记录被拒绝。
  const recalculated = calculateWorkbench(source, month, w, dates)
  const byId = new Map(recalculated.map(day => [day.employee + '|' + day.date, day]))
  const replace = new Set(legacy)
  return results.map(day => replace.has(day) ? byId.get(day.employee + '|' + day.date) ?? day : day)
}

/** 按员工及日期汇总工时与天数指标。 */
export function makeMetricReports(source: AttendanceSource, results: DayResult[], month: string, w: AttendanceWorkspace): { hourMetrics: MetricReport; dayMetrics: MetricReport } {
  results = refreshLegacyLeaveResults(source, results, month, w)
  const hourRaw: MetricValues[] = []
  const dayRows: MetricValues[] = []
  for (const employee of source.employees) {
    const days = results.filter(/* 保留满足“员工等于员工的标识”的记录。 */ d => d.employee === employee.id)
    const byDate = new Map(days.map(day => [day.date, day]))
    let expectedHours = 0, expectedDays = 0
    for (const date of monthDates(month)) {
      const rules = byDate.get(date)?.dayRules ?? (w.roster ? resolveSchedule(w, employee, date).rules : w.rules)
      if (!isRestDate(date, rules)) {
        expectedDays+=rules.transferParts?.reduce((n,p)=>n+p.units,0) ?? 1
        expectedHours += length(workSegments(rules))
      }
    }
    const raw: MetricValues = { id: employee.id, name: employee.name, department: employee.department, expected: expectedHours }
    hourMetricColumns.filter(/* 保留满足“不满足“检查是否包含指定值””的记录。 */ c => !['id', 'name', 'department', 'expected', 'explanation'].includes(c.key)).forEach(/* 按指标定义初始化数值列，身份和说明列另行处理。 */ c => { raw[c.key] = 0 })
    const reasons: string[] = []
    for (const d of days) {
      const m = dayHourMetrics(d, w)
      /** 将本条数据累加到对应指标。 */
      const add = (key: string, value: number) => { raw[key] = Number(raw[key]) + value }
      add('recognized', d.recognizedSeconds); add('worked', d.workedSeconds); add('business', d.businessSeconds)
      add(m.calendarRest ? 'restWorked' : 'weekdayWorked', d.workedSeconds)
      add(m.calendarRest ? 'restBusiness' : 'weekdayBusiness', d.businessSeconds)
      add('leave', d.leaveSeconds); add('absence', m.absence); add('rest', m.rest); add('unknown', m.unknown)
      add('late', d.lateSeconds); add('early', d.earlySeconds); add('overtime', d.overtimeSeconds)
      leaveTypes.forEach(/* 处理 leaveTypes 中的每一项，将本条数据累加到对应指标。 */ (type, i) => add('leave' + (i + 1), d.leaveByTypeSeconds[type]))
      if (m.reasons.length) reasons.push(d.date.slice(5) + '：' + m.reasons.join('、'))
    }
    const difference = ['recognized', 'leave', 'rest', 'absence', 'unknown'].reduce(/* 按工时分类求和并对照应出勤，得到核对差额。 */ (sum, k) => sum + Number(raw[k]), 0) - expectedHours
    const lead = difference ? (difference > 0 ? '多' : '少') + hours(Math.abs(difference)) + 'h' : ''
    if (Number(raw.rest)) reasons.push('排休' + hours(Number(raw.rest)) + 'h')
    if (Number(raw.absence)) reasons.push('登记旷工' + hours(Number(raw.absence)) + 'h')
    if (Number(raw.unknown)) reasons.push('未确认' + hours(Number(raw.unknown)) + 'h')
    if (days.some(/* 检查是否至少有一笔记录尚待人工核对。 */ d => d.pending)) reasons.push('仍有待核对事项')
    if (days.length !== monthDates(month).length) reasons.push('日期结果不完整')
    raw.explanation = [lead, ...reasons].filter(Boolean).join('；') || '—'
    hourRaw.push(raw)
    const counts = dayCountRows(days, w)
    const dr: MetricValues = { id: employee.id, name: employee.name, department: employee.department, expected: expectedDays,
      attendance: counts[1], punchDays: counts[1] - counts[8], business: counts[8], leave: counts[2], rest: counts[10], absence: counts[9], unknown: counts[11] / 2, pending: days.filter(/* 只列仍需人工核对的记录。 */ d => d.pending).length,
      lateCount: new Set(days.filter(/* 保留满足“lateSeconds大于0”的记录。 */ d => d.lateSeconds > 0).map(/* 提取发生迟到的日期以便按天去重。 */ d => d.date)).size,
      earlyCount: new Set(days.filter(/* 保留满足“earlySeconds大于0”的记录。 */ d => d.earlySeconds > 0).map(/* 提取发生早退的日期以便按天去重。 */ d => d.date)).size }
    leaveTypes.forEach(/* 处理 leaveTypes 中的每一项，更新dr['leave' + i]。 */ (_, i) => { dr['leave' + (i + 1)] = counts[3 + i] })
    dr.explanation = dayAnomalies(dr, monthDates(month).length)
    dayRows.push(dr)
  }
  /** 对选定行的相同字段求和。 */
  const sumRows = (columns: MetricColumn[], rows: MetricValues[]): MetricValues => Object.fromEntries(columns.map(/* 按指标逐列建立全员总计，区分数值列与员工信息列。 */ c => [c.key, c.key === 'id' ? '总计' : rows.some(/* 检查是否存在满足“typeof r[c.key]等于“number””的记录。 */ r => typeof r[c.key] === 'number') ? rows.reduce(/* 累计 数据行 中的每一项，合并 s 和 Number(r[c.key] ?? 0)。 */ (s, r) => s + Number(r[c.key] ?? 0), 0) : '']))
  const hourTotal = sumRows(hourMetricColumns, hourRaw)
  const totalDifference = ['recognized', 'leave', 'rest', 'absence', 'unknown'].reduce(/* 重新计算总计行的工时核对差额。 */ (sum, key) => sum + Number(hourTotal[key]), 0) - Number(hourTotal.expected)
  hourTotal.explanation = hourRaw.every(/* 检查每项是否满足“explanation等于“—””的记录。 */ r => r.explanation === '—') ? '—' : '合计' + (totalDifference ? (totalDifference > 0 ? '多' : '少') + hours(Math.abs(totalDifference)) + 'h' : '无净差额') + '；' + hourRaw.filter(/* 保留满足“explanation不等于“—””的记录。 */ r => r.explanation !== '—').length + '人有说明，详见员工行'
  /** 转换内部累计值为展示单位。 */
  const convert = (row: MetricValues): MetricValues => Object.fromEntries(Object.entries(row).map(/* 只将数值指标从秒换算为小时，保留标识与说明。 */ ([k, v]) => [k, typeof v === 'number' ? hours(v) : v]))
  const dayTotal = sumRows(dayMetricColumns, dayRows)
  dayTotal.explanation = dayAnomalies(dayTotal, monthDates(month).length * dayRows.length)
  return { hourMetrics: { columns: hourMetricColumns, rows: hourRaw.map(convert), total: convert(hourTotal) }, dayMetrics: { columns: dayMetricColumns, rows: dayRows, total: dayTotal } }
}
/** 提取当天需要统计的异常。 */
export function dayAnomalies(row: MetricValues, calendarDays: number): string {
  const parts = [['absence', '登记旷工'], ['unknown', '待确认'], ['pending', '待核对']].flatMap(/* 只展示有记录的天数分类，缩短逐日计算说明。 */ ([key, label]) => Number(row[key]) ? [label + row[key] + '天'] : [])
  const difference = ['attendance', 'leave', 'rest', 'absence', 'unknown'].reduce(/* 将已归类天数同日历天数对账，产生核对差异。 */ (sum, key) => sum + Number(row[key]), 0) - calendarDays
  if (difference) parts.unshift('分类合计' + (difference > 0 ? '多' : '少') + Math.abs(difference) + '天')
  return parts.join('；') || '—'
}
/** 返回天数指标的计算口径。 */
export function dayMetricExplanation(row: MetricValues): string {
  return fullMetricExplanation(row, false)
}
/** 返回完整指标的计算口径。 */
export function fullMetricExplanation(row: MetricValues, hour: boolean): string {
  const unit = hour ? 'h' : '天', attendance = hour ? 'recognized' : 'attendance'
  const leaves = leaveTypes.flatMap(/* 展开 leaveTypes 中的每一项，按Number(row['leave' + (i + 1)])选择对应结果。 */ (t, i) => Number(row['leave' + (i + 1)]) ? [t + row['leave' + (i + 1)] + unit] : [])
  const parts: string[] = []
  if (Number(row.expected)) parts.push('应出勤' + row.expected + unit)
  if (Number(row[attendance])) parts.push((hour ? '认可工时' : '实际出勤') + row[attendance] + unit + (Number(row.business) ? '（含因公外出' + row.business + unit + '）' : ''))
  if (Number(row.rest)) parts.push((hour ? '排休' : '休息') + row.rest + unit)
  if (Number(row.leave)) parts.push('休假' + row.leave + unit + (leaves.length ? '（' + leaves.join('，') + '）' : ''))
  for (const [key, label] of [['absence', '登记旷工'], ['unknown', hour ? '未确认' : '待确认'], ['pending', '待核对'], ...(hour ? [['late', '迟到'], ['early', '早退'], ['overtime', '有据加班']] : [])]) {
    if (Number(row[key])) parts.push(label + row[key] + (key === 'pending' ? '天' : unit))
  }
  return parts.join('；') + (parts.length ? '。' : '—')
}
/** 将指标结构展开为可导出的二维表。 */
export function metricMatrix(report: MetricReport): Cell[][] {
  const hour = report.columns.some(/* 检查是否存在满足“键等于“recognized””的记录。 */ c => c.key === 'recognized')
  return [[...report.columns.map(/* 转换 列 中的每一项，取出标签。 */ c => c.label), '汇总说明'], ...[...report.rows, report.total].map(/* 按列顺序展开各员工及总计行，附上指标解释。 */ row => [...report.columns.map(/* 转换 列 中的每一项，计算 row[c.key] ?? ''。 */ c => row[c.key] ?? ''), fullMetricExplanation(row, hour)])]
}
