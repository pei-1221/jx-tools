import type { ReactNode } from 'react'
import { resolveSchedule, weekdays, type Adjustment, type Roster, type Scope } from '../domain/attendance-workbench/roster'
import { rosterSegmentMinutes } from '../domain/attendance-workbench/roster-segments'
import { getTransferBands } from '../domain/attendance-workbench/shift-transfer'
import { workSegments } from '../domain/attendance-workbench/day-schedule'
import { hours, showTime } from '../domain/attendance-workbench/time'
import type { AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'
import './roster-rule-list.css'

export type RosterRuleRef = { period: 'regular' | 'week' | 'date' | 'transfer'; index: number }
type RuleContext = { plan: Roster; employees: Employee[]; workspace?: AttendanceWorkspace }
type RuleActions = {
  onCopy: (row: RosterRuleRef) => void
  onEdit: (row: RosterRuleRef) => void
  onDelete: (row: RosterRuleRef) => void
  disabled?: boolean
}
type Row = { ref: RosterRuleRef; kind: string; scope: string; when: ReactNode; shift: ReactNode; note?: string }

const labels = ['安排类型', '适用范围', '生效时间', '班次安排']
const clock = (value: string) => value.replace(/^(\d\d:\d\d):00$/, '$1')
const band = (start: string, end: string) => clock(start) + '–' + clock(end)

function calendarDate(value: string) {
  const [, month, day] = value.split('-')
  return <time dateTime={value} title={value}>{Number(month)} 月 {Number(day)} 日</time>
}

function regularDays(rest: number[]) {
  const work = [1, 2, 3, 4, 5, 6, 0].filter(day => !rest.includes(day))
  if (!work.length) return '无固定工作日'
  if (work.length === 7) return '每天'
  if (work.length > 2 && work.every((day, i) => !i || day === (work[i - 1] + 1) % 7)) {
    return weekdays[work[0]] + '至' + weekdays[work[work.length - 1]]
  }
  return work.map(day => weekdays[day]).join('、')
}

function scopeLabel(scope: Scope, names: Map<string, string>) {
  if (scope.by === 'all') return '全体员工'
  return scope.by === 'employee' ? names.get(scope.value) || scope.value : scope.value
}

function employeeLabels(employees: Employee[]) {
  const counts = new Map<string, number>()
  for (const person of employees) counts.set(person.name, (counts.get(person.name) ?? 0) + 1)
  return new Map(employees.map(person => [person.id, counts.get(person.name)! > 1 ? person.name + '（' + person.id + '）' : person.name]))
}

function adjustmentShift(entry: Adjustment) {
  if (entry.rest) return '全天排休'
  if (entry.segments?.length) {
    return entry.segments.map((part, i) => <span className="rr-line" key={i}>{band(part.start, part.end)} {part.kind === 'work' ? '上班' : '排休'}</span>)
  }
  if (!entry.start && !entry.end) return '沿用常规班次'
  return '上班 ' + (entry.start ? clock(entry.start) : '沿用') + ' · 下班 ' + (entry.end ? clock(entry.end) : '沿用')
}

/** 指定日期可以覆盖多个不同班次。仅在当前适用员工的有效工时一致时显示统一时数。 */
function segmentSummary(entry: Adjustment, { plan, employees, workspace }: RuleContext) {
  if (!workspace || !entry.segments?.length) return
  const current = { ...workspace, roster: { name: workspace.roster?.name ?? '', plan } }
  let summary: string | undefined
  for (const person of employees) {
    if (entry.by !== 'all' && entry.value !== (entry.by === 'employee' ? person.id : person.department)) continue
    const schedule = resolveSchedule(current, person, entry.when)
    if (schedule.issue || schedule.rest || schedule.segments !== entry.segments) return
    const amount = rosterSegmentMinutes(entry.segments, schedule.rules)
    const text = '上班 ' + hours(amount.work * 60) + ' 小时 · 排休 ' + hours(amount.rest * 60) + ' 小时'
    if (summary !== undefined && summary !== text) return
    summary = text
  }
  return summary
}

function reusableRows(plan: Roster, names: Map<string, string>): Row[] {
  const rows: Row[] = plan.groups.map((group, index) => {
    const shift = workSegments(group.rules).map(([start, end]) => band(showTime(start), showTime(end))).join(' / ')
    return {
      ref: { period: 'regular', index }, kind: '常规工作日', scope: scopeLabel(group, names),
      when: regularDays(group.rules.restWeekdays), shift: group.label ? <>{group.label}<span className="rr-line">{shift}</span></> : shift
    }
  })
  plan.adjustments.forEach((entry, index) => {
    if (entry.period === 'week') rows.push({
      ref: { period: 'week', index }, kind: '每周重复', scope: scopeLabel(entry, names),
      when: '每' + weekdays[Number(entry.when)], shift: adjustmentShift(entry)
    })
  })
  return rows
}

function monthRows(context: RuleContext, names: Map<string, string>): Row[] {
  const rows: Row[] = []
  context.plan.adjustments.forEach((entry, index) => {
    if (entry.period === 'date') rows.push({
      ref: { period: 'date', index }, kind: '指定日期', scope: scopeLabel(entry, names),
      when: calendarDate(entry.when), shift: adjustmentShift(entry), note: segmentSummary(entry, context)
    })
  })
  context.plan.transfers?.forEach((transfer, index) => rows.push({
    ref: { period: 'transfer', index }, kind: '临时调班',
    scope: transfer.members.map(person => names.get(person.id) || person.id).join('、'),
    when: <>{calendarDate(transfer.from)} → {calendarDate(transfer.to)}</>,
    shift: transfer.whole ? '整班调动' : getTransferBands(transfer).map((part, i) =>
      <span className="rr-line" key={i}>{band(part.start, part.end)} → {band(part.newStart, part.newEnd)}</span>)
  }))
  return rows
}

function RuleTable({ rows, caption, actions }: { rows: Row[]; caption: string; actions?: RuleActions }) {
  return <table className={'rr-table' + (actions ? ' rr-editable' : ' rr-readonly')}>
    <caption className="rr-screen">{caption}</caption>
    <thead><tr>{labels.map(label => <th key={label} scope="col">{label}</th>)}{actions && <th scope="col">操作</th>}</tr></thead>
    <tbody>{rows.length ? rows.map(row => <tr key={row.ref.period + row.ref.index}>
      <td className="rr-kind">{row.kind}</td>
      <td className="rr-scope">{row.scope}</td>
      <td data-label={labels[2]}>{row.when}</td>
      <td data-label={labels[3]}><span>{row.shift}</span>{row.note && <small className="rr-note">{row.note}</small>}</td>
      {actions && <td className="rr-action-cell"><div role="group" aria-label={row.kind + '操作'} className="rr-actions">
        <button type="button" disabled={actions.disabled} onClick={() => actions.onCopy(row.ref)}>复制</button>
        <button type="button" disabled={actions.disabled} onClick={() => actions.onEdit(row.ref)}>编辑</button>
        <button type="button" disabled={actions.disabled} onClick={() => actions.onDelete(row.ref)}>删除</button>
      </div></td>}
    </tr>) : <tr><td className="rr-empty" colSpan={actions ? 5 : 4}>{actions ? '暂无安排' : '暂无可保存的规则'}</td></tr>}</tbody>
  </table>
}

export function PlanRuleTable({ plan, employees }: Pick<RuleContext, 'plan' | 'employees'>) {
  return <RuleTable caption="方案规则明细" rows={reusableRows(plan, employeeLabels(employees))}/>
}

export function RosterRuleList({ plan, employees, workspace, ...actions }: RuleContext & RuleActions) {
  const names = employeeLabels(employees)
  const groups = [
    { name: '可保存到方案', hint: '保存方案后，下月可套用。', rows: reusableRows(plan, names) },
    { name: '仅本月使用', hint: '随本月项目保留，下月不带入。', rows: monthRows({ plan, employees, workspace }, names) }
  ]
  return <div className="rr-list">{groups.map(group => <details open key={group.name} className="rr-group">
    <summary><strong>{group.name}</strong><span className="rr-count">{group.rows.length} 条</span><span className="rr-hint">{group.hint}</span></summary>
    <RuleTable caption={group.name} rows={group.rows} actions={actions}/>
  </details>)}</div>
}
