import type { Adjustment, Roster, Scope } from '../domain/attendance-workbench/roster'
import { resolveSchedule } from '../domain/attendance-workbench/roster'
import { rosterSegmentMinutes } from '../domain/attendance-workbench/roster-segments'
import type { AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'
import type { RuleSlot } from './RuleHoursPreview'

export type RuleRow = { slot: RuleSlot; scopes: Scope[]; indices: number[] }

export function ruleListRows(plan: Roster, dates: string[]): RuleRow[] {
  const rows: RuleRow[] = []
  const buckets = new Map<string, { row: RuleRow; employees: Set<string> }>()
  function append(slot: RuleSlot, index: number) {
    const { by, value, ...definition } = slot
    const key = by === 'employee' ? JSON.stringify(definition, (_, item) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.keys(item).sort().map(k => [k,item[k]])) : item) : ''
    const bucket = buckets.get(key)
    if (bucket && !bucket.employees.has(value)) {
      bucket.row.scopes.push({by,value})
      bucket.row.indices.push(index)
      bucket.employees.add(value)
      return
    }
    const row = {slot, scopes:[{by,value}], indices:[index]}
    rows.push(row)
    if (key && !bucket) buckets.set(key,{row,employees:new Set([value])})
  }
  plan.groups.forEach((group,index) => append({...group,period:'regular',when:''},index))
  plan.adjustments.forEach((entry,index) => {
    if (entry.period === 'week' || dates.includes(entry.when)) append(entry,index)
  })
  const rank = (slot: RuleSlot) => (slot.period === 'regular' ? 0 : 3) + ['all','department','employee'].indexOf(slot.by)
  return rows.sort((a,b) => rank(a.slot) - rank(b.slot) || a.slot.when.localeCompare(b.slot.when))
}

export function scopeNames(employees: Employee[]) {
  const names = new Map(employees.map(person=>[person.id,person.name.trim()]))
  const counts = new Map<string,number>()
  for (const name of names.values()) counts.set(name,(counts.get(name) ?? 0)+1)
  return (scope: Scope) => {
    if (scope.by === 'all') return '全体员工'
    if (scope.by === 'department') return '部门 '+scope.value
    const name=names.get(scope.value)
    if (!name || name===scope.value) return '工号 '+scope.value
    return counts.get(name)===1 ? name : name+'（工号 '+scope.value+'）'
  }
}

export function matchesEmployee(scope: Scope, employee: Employee) {
  return scope.by === 'all' || scope.value === (scope.by === 'employee' ? employee.id : employee.department)
}

export function adjustmentSummary(entry: Adjustment) {
  const time = (value?: string) => value?.replace(/^(\d\d:\d\d):00$/, '$1') || '沿用'
  if (entry.rest) return '全天排休'
  if (entry.segments) return entry.segments.map(s =>
    (s.kind === 'work' ? '上班 ' : '排休 ') + time(s.start) + '–' + time(s.end)).join('、')
  return time(entry.start) + '–' + time(entry.end)
}

export function adjustmentDescription(project: AttendanceWorkspace, employees: Employee[], row: RuleRow) {
  const plan = project.roster!.plan
  const entry = plan.adjustments[row.indices[0]]
  const summary = adjustmentSummary(entry)
  if (!entry.segments) return {summary}
  const descriptions = new Set<string>()
  for (const index of row.indices) {
    const adjustment = plan.adjustments[index]
    const values = new Set<string>()
    for (const person of employees.filter(e => matchesEmployee(adjustment,e))) {
      const day = resolveSchedule(project,person,adjustment.when)
      if (day.issue) {
        if (!day.groupIssue && day.indices?.includes(index)) return {summary,issue:day.issue}
        continue
      }
      if (!day.segments || day.segments !== adjustment.segments) continue
      const {work,rest} = day.rest ? {work:0,rest:0} : rosterSegmentMinutes(day.segments,day.rules)
      const hours = (n: number) => Math.round(n / 60 * 100) / 100
      values.add('排班上班 '+hours(work)+' 小时 · 排休 '+hours(rest)+' 小时 · 合计 '+hours(work+rest)+' 小时')
    }
    if (values.size !== 1) return {summary}
    descriptions.add([...values][0])
  }
  return {summary,detail:descriptions.size === 1 ? [...descriptions][0] : undefined}
}
