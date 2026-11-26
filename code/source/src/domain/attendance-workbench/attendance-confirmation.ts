import { employeeWorkspace } from './roster.ts'
import type { AttendanceSource, AttendanceWorkspace, Supplement } from './types.ts'
import { calculateWorkbench } from './calculate.ts'
import { isRestDate } from './calendar.ts'
import { saveSupplement } from './records.ts'
import { validateWorkspace } from './rules.ts'
import { intersect, length, seconds, validDate } from './time.ts'
import { shiftSegments } from './day-schedule.ts'

/** Confirmation opens the employee's existing shift; it never creates a punch. */
/** 仅对已登记员工的休息日生成出勤确认。必须有当天真实打卡或补卡，并记录核实依据和时段。 */
export function attendanceConfirmation(
  source: AttendanceSource, month: string, w: AttendanceWorkspace,
  employee: string, date: string, reason: string, id: string = crypto.randomUUID(),
  range?: { start: string; end: string }
): Supplement {
  validateWorkspace(w)
  const effective=employeeWorkspace(w,source.employees,employee,date)
  if (!reason.trim()) throw Error('请填写核实依据。')
  if (!validDate(date) || !date.startsWith(month + '-') || !source.employees.some(/* 员工须来自当前导入表，防止把确认记录挂到其他项目。 */ e => e.id === employee))
    throw Error('员工或日期无效。')
  if (!isRestDate(date, effective.rules)) throw Error('工作日已按规则计算，无需确认出勤。')
  if (!source.punches.some(/* 查找该员工当天的原始打卡凭据。 */ p => p.employee === employee && p.date === date) &&
      !w.supplements.some(/* 没有原始卡时，已登记的补卡也可作为当天确有打卡的依据。 */ n => n.employee === employee && n.date === date && n.type === '补卡'))
    throw Error('当天没有打卡记录，请先核实并补卡。')
  const start = range ? range.start : effective.rules.points[0].scheduled
  const end = range ? range.end : effective.rules.points[3].scheduled
  if (!start.trim() || !end.trim()) throw Error('确认出勤请填写开始、结束时间。')
  if (seconds(end) <= seconds(start)) throw Error('结束时间须晚于开始时间。')
  return { id, employee, date, type: '确认出勤', start,
    end, reason: reason.trim(), confirmSchedule: true }
}

/** Commit schedule confirmation and the complete choice of real cards atomically. */
/** 把休息日出勤确认和人工选定的真实卡点一起校验；成功时同时返回新的工作区与选卡审计记录。 */
export function confirmAttendancePunches(
  source: AttendanceSource, month: string, w: AttendanceWorkspace,
  employee: string, date: string, choices: Record<number, string>, reason: string
): AttendanceWorkspace {
  const effective=employeeWorkspace(w,source.employees,employee,date)
  const oldDay = calculateWorkbench(source, month, w).find(/* 保存修改前实际采用的卡点，供人工核实记录对照。 */ d => d.employee === employee && d.date === date)
  const existing = w.supplements.find(/* 再次确认同一天时复用原确认记录，避免重复计算应出勤。 */ n => n.employee === employee && n.date === date && n.type === '确认出勤')
  let next = saveSupplement(w, attendanceConfirmation(source, month, w, employee, date, reason, existing?.id), source.employees, month)
  const day = calculateWorkbench(source, month, next).find(/* 确认排班后重新取得当天的可选打卡和实际应出勤时段。 */ d => d.employee === employee && d.date === date)!
  const nodes = effective.rules.mode === 'two' ? [0, 3] : [0, 1, 2, 3]
  if (Object.keys(choices).some(/* 拒绝当前两卡或四卡模式之外的人工选择。 */ key => !nodes.includes(Number(key)))) throw Error('卡点无效。')
  const overrides = nodes.flatMap(/* 仅为核实过的真实卡点建立覆盖记录；未指定的节点沿用自动取卡。 */ node => {
    if (!choices[node]) return [] // Missing cards remain missing; no synthetic endpoint.
    const punch = day.punches.find(/* 根据来源标识选择该员工当天的卡，避免把相同时刻的其他打卡当作依据。 */ p => p.id === choices[node])
    if (!punch) throw Error('请选择该员工当天已有的真实打卡。')
    const segment = shiftSegments(effective)[effective.rules.mode === 'two' ? 0 : node < 2 ? 0 : 1]
    if (!length(day.workingIntervals.map(/* 校验所选卡点所对应的班段当天确有应出勤时间。 */ part => intersect(part, segment))))
      throw Error('该时段已确认休息，请先核对休息记录。')
    return [{ employee, date, node, mode: effective.rules.mode, punch: { ...punch }, reason: reason.trim() }]
  })
  if (!length(day.workingIntervals)) throw Error('当天已确认休息，请先核对休息记录。')
  next = { ...next, punchOverrides: [...(w.punchOverrides ?? []).filter(/* 整组替换当前员工当天的人工选卡，保留其他员工和日期的选择。 */ p => p.employee !== employee || p.date !== date), ...overrides] }
  const result = calculateWorkbench(source, month, next).find(/* 重新计算当天结果，以实际选卡顺序验证组合是否合法。 */ d => d.employee === employee && d.date === date)!
  if (result.issues.some(/* 发现卡点重复或上下班顺序冲突时，整次确认作废。 */ issue => issue.includes('取卡冲突')))
    throw Error('上下班卡点顺序无效或同一卡点被重复采用，请重新选择。')
  return { ...next, punchAudit: [...(w.punchAudit ?? []), ...overrides.map(/* 分别记录本次人工采用的卡及修改前的选卡证据。 */ p => ({
    at: new Date().toISOString(), employee, date, node: p.node, mode: effective.rules.mode, reason: reason.trim(),
    before: oldDay?.selected[p.node] ?? null, after: p.punch, action: '选卡' as const,
  }))] }
}
