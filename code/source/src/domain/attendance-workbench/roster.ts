import { adjustedDay, validateTransfers, type ShiftTransfer } from './shift-transfer.ts'
import { isRestDate, setCalendarDate } from './calendar.ts'
import { validateRosterSegments, type RosterSegment } from './roster-segments.ts'
import { validateRules } from './rules.ts'
import { validDate, seconds, showTime } from './time.ts'
import type { AttendanceWorkspace, Employee, Rules } from './types.ts'

export type Scope = { by: 'all' | 'department' | 'employee'; value: string }
export type ShiftGroup = Scope & { rules: Rules; label?: string }
export type Adjustment = Scope & { period: 'week' | 'date'; when: string; start?: string; end?: string; rest?: boolean; segments?: RosterSegment[] }
export type Roster = { transfers?: ShiftTransfer[]; groups: ShiftGroup[]; adjustments: Adjustment[] }
export type Schedule = { rules: Rules; reason: string; rest: boolean; scheduledRest?: boolean; issue?: string; indices?: number[]; groupIssue?: boolean; segments?: RosterSegment[]; label?: string; basis?: string }
export const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
export const priorityText = '指定日期 → 每周重复 → 常规工作日。同一层按员工 → 部门 → 全体。'

/** 旧模板直接保存班次数组；单日调整只随当前考勤项目保存。 */
export function templateRoster(input: Roster | ShiftGroup[]): Roster {
  const data = Array.isArray(input) ? { groups: input, adjustments: [] } : input
  validateRoster(data)
  return { groups: data.groups.map(g => ({ ...g, rules: { ...g.rules, workDates: [], restDates: [] } })), adjustments: data.adjustments.filter(a => a.period === 'week') }
}

/** 修改全局规则时，同步全体班次及其他班次中原本继承全局的字段。 */
export function syncGlobalSchedule(workspace: AttendanceWorkspace, rules: Rules): AttendanceWorkspace {
  if (!workspace.roster) return { ...workspace, rules }
  const previous = workspace.rules
  const defaultLunch = { enabled: false, start: '12:00', end: '14:00' }
  const groups = workspace.roster.plan.groups.map(group => {
    function inherit<T>(local: T, before: T, after: T): T {
      const original = JSON.stringify(before)
      return JSON.stringify(after) !== original && (group.by === 'all' || JSON.stringify(local) === original) ? after : local
    }
    const updated = { ...group.rules }
    function updateField<K extends keyof Rules>(key: K) {
      updated[key] = inherit(updated[key], previous[key], rules[key])
    }
    for (const key of ['mode','noonFrom','noonTo','gapMinutes','graceMinutes','lateMode','earlyMode','restWeekdays','workDates','restDates'] as const) updateField(key)
    updated.points = updated.points.map((point, index) => {
      const old = previous.points[index], next = rules.points[index]
      return { scheduled: inherit(point.scheduled,old.scheduled,next.scheduled), from: inherit(point.from,old.from,next.from), to: inherit(point.to,old.to,next.to) }
    }) as Rules['points']
    if (JSON.stringify(previous.lunch) !== JSON.stringify(rules.lunch)) {
      const old = previous.lunch ?? defaultLunch, local = updated.lunch ?? defaultLunch, next = rules.lunch ?? defaultLunch
      updated.lunch = { enabled: inherit(local.enabled,old.enabled,next.enabled), start: inherit(local.start,old.start,next.start), end: inherit(local.end,old.end,next.end) }
    }
    return { ...group, rules: updated }
  })
  return { ...workspace, rules, roster: { ...workspace.roster, plan: { ...workspace.roster.plan, groups } } }
}

/** 校验从工作区备份或已保存模板读取的排班结构，具体取卡窗口在匹配日期后校验。 */
export function validateRoster(data: Roster) {
  if (!data || !Array.isArray(data.groups) || !Array.isArray(data.adjustments)) throw Error('排班规则格式无效。')
  for (const x of [...data.groups, ...data.adjustments]) {
    if (!x || !['all', 'department', 'employee'].includes(x.by) || typeof x.value !== 'string' || (x.by === 'all' ? x.value !== '' : !x.value.trim())) throw Error('排班适用范围无效。')
  }
  validateTransfers(data.transfers)
  for (const group of data.groups) {
    validateRules(group.rules)
    if (group.label !== undefined && (typeof group.label !== 'string' || !group.label.trim() || group.label.length > 20)) throw Error('班次名称无效。')
  }
  for (const a of data.adjustments) {
    if (!(a.period === 'week' ? /^[0-6]$/.test(a.when) : a.period === 'date' && validDate(a.when)) || (a.rest !== undefined && typeof a.rest !== 'boolean')) throw Error('排班生效日期无效。')
    if (a.segments !== undefined) {
      if (a.period !== 'date' || a.rest || a.start || a.end) throw Error('仅指定日期的调整班次可以设置分段。')
      validateRosterSegments(a.segments)
    }
    for (const time of [a.start, a.end]) if (time !== undefined) seconds(time)
  }
}
/** 找出同一日期类型中范围最具体的一组规则；保留同级候选供定位冲突。 */
function matching<T extends Scope>(rows: T[], person: Employee, include: (x: T) => boolean) {
  const matches = rows.map((item, index) => ({ item, index })).filter(({ item }) => include(item) && (item.by === 'all' || item.value === (item.by === 'employee' ? person.id : person.department)))
  for (const by of ['employee', 'department', 'all']) {
    const selected = matches.filter(({ item }) => item.by === by)
    if (selected.length) return selected
  }
  return []
}
export function scopeText(scope: Scope) {
  return scope.by === 'all' ? '全体员工' : (scope.by === 'department' ? '部门 ' : '员工 ') + scope.value
}

/** 按员工日期合并规则。逐个字段继承，低优先级不确定的时间只在仍会影响结果时阻止计算。 */
export function resolveSchedule(w: AttendanceWorkspace, person: Employee, date: string): Schedule {
  const day = resolveBaseSchedule(w, person, date)
  return adjustedDay(day, w.roster?.plan.transfers, person.id, date, other => resolveBaseSchedule(w, person, other))
}
function resolveBaseSchedule(w: AttendanceWorkspace, person: Employee, date: string): Schedule {
  const plan = w.roster?.plan
  const fallback = { rules: w.rules, reason: '常规工作日', rest: isRestDate(date, w.rules), scheduledRest: w.rules.restDates.includes(date) }
  if (!plan) return fallback
  const groups = matching(plan.groups, person, () => true)
  if (!groups.length) return { ...fallback, issue: '没有匹配到常规班次', groupIssue: true, indices: [] }
  const base = groups[0].item
  if (groups.some(g => (g.item.label || '常规班') !== (base.label || '常规班') || JSON.stringify(g.item.rules) !== JSON.stringify(base.rules))) return { ...fallback, issue: '同一范围有多个常规班次', groupIssue: true, indices: groups.map(g => g.index) }
  let rules = { ...base.rules, workDates: w.rules.workDates, restDates: w.rules.restDates }
  let rest = isRestDate(date, rules), reason = scopeText(base) + ' · 常规工作日'
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay()
  const weekly = matching(plan.adjustments, person, a => a.period === 'week' && a.when === String(weekday))
  const daily = matching(plan.adjustments, person, a => a.period === 'date' && a.when === date)
  const segments = daily[0]?.item.segments
  if (daily.some(row => JSON.stringify(row.item.segments) !== JSON.stringify(segments)))
    return {rules, rest, reason, issue: '同级规则冲突', indices: daily.map(row => row.index)}
  const explicitWork = daily.some(x => !x.item.rest && !x.item.segments)
  const layers = [...(!rest || explicitWork ? [weekly] : []), daily].filter(rows => rows.length)
  const fields: { start?: string; end?: string } = {}
  const fieldRows: Partial<Record<'start' | 'end', number[]>> = {}
  const errors = new Map<string, number[]>()
  let latest: number[] = []
  for (const rows of layers) {
    const first = rows[0].item
    latest = rows.map(r => r.index)
    reason = scopeText(first) + (first.period === 'date' ? ' · 指定日期' : ' · 每' + weekdays[weekday])
    const kinds = new Set(rows.map(r => !!r.item.rest))
    if (kinds.size > 1) errors.set('安排', latest)
    else {
      errors.delete('安排')
      if (!first.segments) rest = !!first.rest
    }
    for (const field of ['start', 'end'] as const) {
      const values = new Set(rows.map(r => r.item[field]).filter((v): v is string => v !== undefined).map(v => showTime(seconds(v)).replace(/^(\d\d:\d\d):00$/, '$1')))
      if (values.size > 1) errors.set(field, latest)
      else if (values.size === 1) {
        errors.delete(field)
        fields[field] = [...values][0]
        fieldRows[field] = rows.filter(r => r.item[field] !== undefined).map(r => r.index)
      }
    }
  }
  const conflict = errors.get('安排') ?? (!rest ? [...errors.values()][0] : undefined)
  if (conflict) return { rules, rest, reason, issue: '同级规则冲突', indices: conflict }
  if (rest !== isRestDate(date, rules)) rules = setCalendarDate(rules, date, rest)
  if (!rest && (fields.start || fields.end)) {
    rules = { ...rules, points: rules.points.map((p, i) => ({ ...p, scheduled: (i === 0 ? fields.start : i === 3 ? fields.end : undefined) ?? p.scheduled })) as Rules['points'] }
    try {
      validateRules(rules)
    } catch (e) {
      const culprit = (['start', 'end'] as const).find(field => {
        const point = rules.points[field === 'start' ? 0 : 3]
        return fieldRows[field] && (seconds(point.scheduled) < seconds(point.from) || seconds(point.scheduled) > seconds(point.to))
      })
      return { rules, rest, reason, issue: e instanceof Error ? e.message : '班次时间无效', indices: (culprit && fieldRows[culprit]) || latest }
    }
  }
  if (segments && !rest && (seconds(segments[0].start) > seconds(rules.points[0].scheduled) || seconds(segments.at(-1)!.end) < seconds(rules.points[3].scheduled)))
    return {rules, rest, reason, issue: '指定日期时段须覆盖原班次 ' + rules.points[0].scheduled + '–' + rules.points[3].scheduled, indices: latest}
  const basis = reason.startsWith('员工 ') ? '员工专属' : reason.startsWith('部门 ') ? '部门' : '全体默认'
  return { rules, rest, segments, label: base.label || '常规班', basis, scheduledRest: rest && (layers.length > 0 || rules.restDates.includes(date)), reason: rest && !layers.length ? '工作日历 · 休息日' : reason }
}
/** 人工核对时根据同一排班解析器选取当天实际规则。 */
export function employeeWorkspace(w: AttendanceWorkspace, employees: Employee[], id: string, date: string) {
  if (!w.roster) return w
  const employee = employees.find(e => e.id === id)
  if (!employee) throw Error('未匹配到当前员工。')
  const resolved = resolveSchedule(w, employee, date)
  if (resolved.issue) throw Error(employee.name + ' ' + date + ' · ' + resolved.issue)
  return { ...w, rules: resolved.rules }
}
