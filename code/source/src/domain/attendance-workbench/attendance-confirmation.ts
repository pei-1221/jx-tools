import type { AttendanceSource, AttendanceWorkspace, Supplement } from './types.ts'
import { calculateWorkbench } from './calculate.ts'
import { isRestDate } from './calendar.ts'
import { saveSupplement } from './records.ts'
import { validateWorkspace } from './rules.ts'
import { intersect, length, seconds, validDate } from './time.ts'
import { shiftSegments } from './day-schedule.ts'

/** Confirmation opens the employee's existing shift; it never creates a punch. */
export function attendanceConfirmation(
  source: AttendanceSource, month: string, w: AttendanceWorkspace,
  employee: string, date: string, reason: string, id: string = crypto.randomUUID(),
  range?: { start: string; end: string }
): Supplement {
  validateWorkspace(w)
  if (!reason.trim()) throw Error('请填写核实依据。')
  if (!validDate(date) || !date.startsWith(month + '-') || !source.employees.some(e => e.id === employee))
    throw Error('员工或日期无效。')
  if (!isRestDate(date, w.rules)) throw Error('工作日已按规则计算，无需确认出勤。')
  if (!source.punches.some(p => p.employee === employee && p.date === date) &&
      !w.supplements.some(n => n.employee === employee && n.date === date && n.type === '补卡'))
    throw Error('当天没有打卡记录，请先核实并补卡。')
  const start = range ? range.start : w.rules.points[0].scheduled
  const end = range ? range.end : w.rules.points[3].scheduled
  if (!start.trim() || !end.trim()) throw Error('确认出勤请填写开始、结束时间。')
  if (seconds(end) <= seconds(start)) throw Error('结束时间须晚于开始时间。')
  return { id, employee, date, type: '确认出勤', start,
    end, reason: reason.trim(), confirmSchedule: true }
}

/** Commit schedule confirmation and the complete choice of real cards atomically. */
export function confirmAttendancePunches(
  source: AttendanceSource, month: string, w: AttendanceWorkspace,
  employee: string, date: string, choices: Record<number, string>, reason: string
): AttendanceWorkspace {
  const oldDay = calculateWorkbench(source, month, w).find(d => d.employee === employee && d.date === date)
  const existing = w.supplements.find(n => n.employee === employee && n.date === date && n.type === '确认出勤')
  let next = saveSupplement(w, attendanceConfirmation(source, month, w, employee, date, reason, existing?.id), source.employees, month)
  const day = calculateWorkbench(source, month, next).find(d => d.employee === employee && d.date === date)!
  const nodes = w.rules.mode === 'two' ? [0, 3] : [0, 1, 2, 3]
  if (Object.keys(choices).some(key => !nodes.includes(Number(key)))) throw Error('卡点无效。')
  const overrides = nodes.flatMap(node => {
    if (!choices[node]) return [] // Missing cards remain missing; no synthetic endpoint.
    const punch = day.punches.find(p => p.id === choices[node])
    if (!punch) throw Error('请选择该员工当天已有的真实打卡。')
    const segment = shiftSegments(w)[w.rules.mode === 'two' ? 0 : node < 2 ? 0 : 1]
    if (!length(day.workingIntervals.map(part => intersect(part, segment))))
      throw Error('该时段已确认休息，请先核对休息记录。')
    return [{ employee, date, node, mode: w.rules.mode, punch: { ...punch }, reason: reason.trim() }]
  })
  if (!length(day.workingIntervals)) throw Error('当天已确认休息，请先核对休息记录。')
  next = { ...next, punchOverrides: [...(w.punchOverrides ?? []).filter(p => p.employee !== employee || p.date !== date), ...overrides] }
  const result = calculateWorkbench(source, month, next).find(d => d.employee === employee && d.date === date)!
  if (result.issues.some(issue => issue.includes('取卡冲突')))
    throw Error('上下班卡点顺序无效或同一卡点被重复采用，请重新选择。')
  return { ...next, punchAudit: [...(w.punchAudit ?? []), ...overrides.map(p => ({
    at: new Date().toISOString(), employee, date, node: p.node, mode: w.rules.mode, reason: reason.trim(),
    before: oldDay?.selected[p.node] ?? null, after: p.punch, action: '选卡' as const,
  }))] }
}
