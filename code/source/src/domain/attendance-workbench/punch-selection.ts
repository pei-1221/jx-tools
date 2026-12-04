import { employeeWorkspace } from './roster.ts'
import type { AttendanceSource, AttendanceWorkspace } from './types.ts'
import { calculateWorkbench } from './calculate.ts'
import { validateWorkspace } from './rules.ts'
import { intersect, length } from './time.ts'
import { shiftSegments } from './day-schedule.ts'
import { matchesPunchNode, selectedPunchAt } from './punch-validation.ts'

/** 按员工、日期和节点保存人工选卡或恢复自动取卡，冲突时拒绝整次修改，成功时记录前后依据。 */
export function changePunchSelection(
  source: AttendanceSource, month: string, w: AttendanceWorkspace,
  employee: string, date: string, node: number, punchId: string | null, reason: string
): AttendanceWorkspace {
  validateWorkspace(w)
  const effective=employeeWorkspace(w,source.employees,employee,date)
  if (!reason.trim()) throw Error('请填写核实依据。')
  if (!date.startsWith(month + '-') || !source.employees.some(/* 限制操作对象为本次导入的员工，避免跨数据源选卡。 */ (e) => e.id === employee)) throw Error('员工、日期或卡点无效。')
  const oldDay = calculateWorkbench(source, month, w).find(/* 取出修改前系统采用的卡，留作审计对照。 */ (d) => d.employee === employee && d.date === date)
  if (!oldDay) throw Error('当天记录不存在。')
  const splitIndex = Math.floor((node - 4) / 2)
  const split = oldDay.datePunches?.[splitIndex]
  if (oldDay.datePunches ? !Number.isInteger(node) || node < 4 || !split
    : !(effective.rules.mode === 'two' ? [0, 3] : [0, 1, 2, 3]).includes(node)) throw Error('员工、日期或卡点无效。')
  const session = split?.parent ?? (effective.rules.mode === 'two' || node < 2 ? 0 : 1)
  const segment = split?.session.scheduled ?? shiftSegments(effective)[session]
  const splitKey = split ? { segmentKey: split.key } : {}
  if (punchId !== null && !length(oldDay.workingIntervals.map(/* 手选卡须落在需要出勤的班段上，防止给已确认休息的时段补记工时。 */ (part) => intersect(part, segment))))
    throw Error('该时段无需出勤，请先核对工作安排。')
  const punch = punchId === null ? null : oldDay.punches.find(/* 仅允许选择当天列表中已有的凭据，保留来源单元格。 */ (p) => p.id === punchId)
  if (punchId !== null && !punch) throw Error('请选择该员工当天已有的真实打卡。')
  const retained = (w.punchOverrides ?? []).filter(choice => {
    if (choice.employee !== employee || choice.date !== date) return true
    if (choice.node === node) return false
    // 恢复自动时一并移除同日已失效的节点，保留仍可匹配的其他手选卡。
    return punchId !== null || (choice.mode === effective.rules.mode && matchesPunchNode(oldDay, choice.node, choice.segmentKey))
  })
  const next: AttendanceWorkspace = {
    ...w,
    punchOverrides: punch
      ? [...retained, { employee, date, node, ...splitKey, mode: effective.rules.mode, punch: { ...punch }, reason: reason.trim() }]
      : retained,
  }
  const day = calculateWorkbench(source, month, next).find(/* 按照新选择复算，使用实际计算结果来核验卡点的相对顺序。 */ (d) => d.employee === employee && d.date === date)!
  const target = split ? day.datePunches![splitIndex].session : day.sessions[session]
  if (punch && target.issues.some(/* 只要成对卡点重复或顺序冲突，就拒绝保存当前选择。 */ (issue) => issue.includes('取卡冲突')))
    throw Error('上下班卡点顺序无效或同一卡点被重复采用，请重新选择。')
  const before = selectedPunchAt(oldDay, node), after = selectedPunchAt(day, node)
  return {
    ...next,
    punchAudit: [...(w.punchAudit ?? []), {
      at: new Date().toISOString(), employee, date, node, ...splitKey, mode: effective.rules.mode,
      reason: reason.trim(), before: before ? { ...before } : null,
      after: after ? { ...after } : null,
      action: punchId === null ? '恢复自动' : '选卡',
    }],
  }
}
