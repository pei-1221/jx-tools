import { validatePunchOverrides } from './punch-validation.ts'
import { absenceTypes, statusLabels } from './types.ts'
import type { AttendanceWorkspace, Rules, Supplement, Employee } from './types.ts'
import { seconds, validDate } from './time.ts'

export function validateRules(r: Rules): void {
  if (!['four', 'two'].includes(r.mode) || !Array.isArray(r.points) || r.points.length !== 4)
    throw Error('班次结构无效。')
  const points = r.points.map((p) => ({
    scheduled: seconds(p.scheduled),
    from: seconds(p.from),
    to: seconds(p.to),
  }))
  // Midday nodes use the shared noon window, not the hidden legacy point windows.
  for (const i of [0, 3]) {
    const p = points[i]
    if (p.from > p.to || p.from > p.scheduled || p.to < p.scheduled)
      throw Error('取卡窗口必须包含对应班次时间。')
  }
  const scheduled = points.map((p) => p.scheduled)
  if (
    (r.mode === 'four' && scheduled.some((s, i) => i > 0 && s <= scheduled[i - 1])) ||
    scheduled[0] >= scheduled[3]
  )
    throw Error('班次时间须按同日顺序排列，不支持跨夜。')
  if (r.lunch !== undefined) {
    if (!r.lunch || typeof r.lunch.enabled !== 'boolean' ||
        typeof r.lunch.start !== 'string' || typeof r.lunch.end !== 'string')
      throw Error('午休设置结构无效。')
    if (r.mode === 'two' && r.lunch.enabled) {
      const start = seconds(r.lunch.start), end = seconds(r.lunch.end)
      if (start >= end || start <= scheduled[0] || end >= scheduled[3])
        throw Error('午休须位于上下班时间之间，结束须晚于开始。')
    }
  }
  if (
    !Number.isInteger(r.gapMinutes) ||
    r.gapMinutes < 1 ||
    r.gapMinutes > 720 ||
    !Number.isInteger(r.graceMinutes) ||
    r.graceMinutes < 0 ||
    r.graceMinutes > 1439
  )
    throw Error('间隔须为1—720整数分钟，宽限须为0—1439整数分钟。')
  if (
    !['scheduled', 'excess'].includes(r.lateMode) ||
    !['scheduled', 'excess'].includes(r.earlyMode)
  )
    throw Error('迟到早退计算口径无效。')
  if (r.mode === 'four') {
    const from = seconds(r.noonFrom),
      to = seconds(r.noonTo)
    if (
      from > scheduled[1] ||
      to < scheduled[2] ||
      from >= to ||
      to - from < r.gapMinutes * 60 ||
      points[0].to >= from ||
      to >= points[3].from
    )
      throw Error('中午窗口须包含中午两节点、容纳最小间隔，并与上午上班及下午下班窗口分开。')
  }
  if (
    !Array.isArray(r.restWeekdays) ||
    !r.restWeekdays.every((x) => Number.isInteger(x) && x >= 0 && x <= 6)
  )
    throw Error('休息星期设置无效。')
  if (
    !Array.isArray(r.workDates) ||
    !Array.isArray(r.restDates) ||
    ![...r.workDates, ...r.restDates].every(validDate) ||
    r.workDates.some((d) => r.restDates.includes(d))
  )
    throw Error('日期例外无效，或同一天同时设为工作日和休息日。')
}
export function validateSupplements(
  notes: Supplement[],
  employees: Employee[],
  month: string
): void {
  const ids = new Set<string>(),
    members = new Set(employees.map((e) => e.id))
  for (const note of notes) {
    if (
      !note ||
      typeof note.id !== 'string' ||
      ids.has(note.id) ||
      !members.has(note.employee) ||
      !validDate(note.date) ||
      !note.date.startsWith(month + '-') ||
      !note.reason?.trim() ||
      (note.confirmSchedule !== undefined && note.confirmSchedule !== true) ||
      ![...absenceTypes, '补卡', '加班', '休息日确认', '确认出勤'].includes(note.type)
    )
      throw Error('补充记录须有唯一编号、有效员工、本月日期、类型和原因。')
    if (note.type === '确认出勤' && note.confirmSchedule !== true) throw Error('确认出勤须明确确认。')
    ids.add(note.id)
    const a = seconds(note.start),
      b = seconds(note.end)
    if (note.type !== '补卡' && a >= b) throw Error('补充记录结束时间须晚于开始时间。')
    if (note.type === '补卡' && a !== b) throw Error('补卡只允许单个时间点。')
    for (const previous of notes.slice(0, notes.indexOf(note))) {
      if (previous.employee !== note.employee || previous.date !== note.date) continue
      if (previous.type === '确认出勤' && note.type === '确认出勤') throw Error('已存在当天确认出勤记录。')
      if (previous.type === note.type && previous.start === note.start && previous.end === note.end)
        throw Error('已存在相同补充记录。')
      if (
        note.type === '补卡' ||
        previous.type === '补卡' ||
        note.type === '确认出勤' || previous.type === '确认出勤' ||
        ((note.type === '休息日确认' || previous.type === '休息日确认') &&
          !note.confirmSchedule && !previous.confirmSchedule)
      )
        continue
      if (Math.max(seconds(previous.start), a) < Math.min(seconds(previous.end), b))
        throw Error('同一员工、日期的补充时段重叠，请先核对原记录。')
    }
  }
}
export function validateWorkspace(value: unknown): asserts value is AttendanceWorkspace {
  if (!value || typeof value !== 'object') throw Error('考勤工作区无效。')
  const w = value as AttendanceWorkspace
  if (
    w.version !== 1 ||
    !Array.isArray(w.supplements) ||
    !Array.isArray(w.journal) ||
    !w.rules ||
    !w.symbols
  )
    throw Error('考勤工作区结构无效。')
  // Draft times can be temporarily blank while typing; calculation validates semantics.
  if (
    (w.rules.lunch !== undefined && (!w.rules.lunch ||
      typeof w.rules.lunch.enabled !== 'boolean' || typeof w.rules.lunch.start !== 'string' ||
      typeof w.rules.lunch.end !== 'string')) ||
    !Array.isArray(w.rules.points) ||
    w.rules.points.length !== 4 ||
    !w.rules.points.every(
      (p) =>
        p && ['scheduled', 'from', 'to'].every((k) => typeof p[k as keyof typeof p] === 'string')
    ) ||
    !['four', 'two'].includes(w.rules.mode) ||
    !['noonFrom', 'noonTo'].every((k) => typeof w.rules[k as 'noonFrom'] === 'string') ||
    !['gapMinutes', 'graceMinutes'].every((k) => Number.isFinite(w.rules[k as 'gapMinutes'])) ||
    !['lateMode', 'earlyMode'].every((k) =>
      ['scheduled', 'excess'].includes(w.rules[k as 'lateMode'])
    ) ||
    !['restWeekdays', 'workDates', 'restDates'].every((k) =>
      Array.isArray(w.rules[k as 'restWeekdays'])
    )
  )
    throw Error('考勤规则草稿结构无效。')
  if (
    !w.rules.restWeekdays.every((n) => Number.isInteger(n) && n >= 0 && n <= 6) ||
    ![...w.rules.workDates, ...w.rules.restDates].every((d) => typeof d === 'string')
  )
    throw Error('工作日历草稿无效。')
  validatePunchOverrides(w)
  for (const s of w.supplements) {
    if (
      !s ||
      !['id', 'employee', 'date', 'type', 'start', 'end', 'reason'].every(
        (k) => typeof s[k as keyof Supplement] === 'string'
      ) ||
      ![...absenceTypes, '补卡', '加班', '休息日确认', '确认出勤'].includes(s.type) ||
      (s.confirmSchedule !== undefined && s.confirmSchedule !== true)
    )
      throw Error('补充记录结构无效。')
  }
  if (
    !w.journal.every(
      (j) =>
        j &&
        typeof j.at === 'string' &&
        ['新增', '修改', '删除'].includes(j.action) &&
        [j.before, j.after]
          .filter(Boolean)
          .every(
            (s) =>
              s &&
              (s.confirmSchedule === undefined || s.confirmSchedule === true) &&
              ['id', 'employee', 'date', 'type', 'start', 'end', 'reason'].every(
                (k) => typeof s[k as keyof Supplement] === 'string'
              )
          )
    )
  )
    throw Error('考勤修改记录无效。')
  if (
    !statusLabels.every(
      (k) =>
        typeof w.symbols[k] === 'string' &&
        w.symbols[k].trim().length > 0 &&
        w.symbols[k].length <= 8
    )
  )
    throw Error('考勤符号须填写1—8个字符。')
}
