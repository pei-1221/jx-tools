import { employeeWorkspace } from './roster.ts'
import type { AttendanceSource, AttendanceWorkspace, DayResult } from './types.ts'
import { calculateWorkbench } from './calculate.ts'
import { validateWorkspace } from './rules.ts'
import { intersect, length } from './time.ts'
import { shiftSegments } from './day-schedule.ts'

export function punchAtNode(day: DayResult, node: number) {
  return node < 4 ? day.selected[node] : day.datePunches?.[Math.floor((node-4)/2)]?.session.selected[node%2]
}
export function matchesNode(day: DayResult, node: number, key?: string) {
  return day.datePunches ? node>=4 && !!key && day.datePunches[Math.floor((node-4)/2)]?.key===key : node<4 && !key
}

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
  const part = oldDay.datePunches?.[Math.floor((node-4)/2)]
  if (oldDay.datePunches ? !part || !Number.isInteger(node) || node<4 :
      !(effective.rules.mode==='two'?[0,3]:[0,1,2,3]).includes(node)) throw Error('员工、日期或卡点无效。')
  const key = part ? {segmentKey:part.key} : {}
  const session = effective.rules.mode === 'two' ? 0 : node < 2 ? 0 : 1
  const segment = part?.session.scheduled ?? shiftSegments(effective)[session]
  if (punchId !== null && !length(oldDay.workingIntervals.map(/* 手选卡须落在需要出勤的班段上，防止给已确认休息的时段补记工时。 */ (part) => intersect(part, segment))))
    throw Error('该时段无需出勤，请先核对工作安排。')
  const punch = punchId === null ? null : oldDay.punches.find(/* 仅允许选择当天列表中已有的凭据，保留来源单元格。 */ (p) => p.id === punchId)
  if (punchId !== null && !punch) throw Error('请选择该员工当天已有的真实打卡。')
  const next: AttendanceWorkspace = {
    ...w,
    punchOverrides: [
      ...(w.punchOverrides ?? []).filter(/* 移除本次被替代的旧选择，保留无关日期和员工的人工判断。 */ (p) => !(p.employee === employee && p.date === date && (p.node === node || (punchId === null && (p.mode !== effective.rules.mode || !matchesNode(oldDay,p.node,p.segmentKey)))))),
      ...(punch ? [{ employee, date, node, ...key, mode: effective.rules.mode, punch: { ...punch }, reason: reason.trim() }] : []),
    ],
  }
  const day = calculateWorkbench(source, month, next).find(/* 按照新选择复算，使用实际计算结果来核验卡点的相对顺序。 */ (d) => d.employee === employee && d.date === date)!
  if (punch && (part ? day.datePunches![Math.floor((node-4)/2)].session : day.sessions[session]).issues.some(/* 只要成对卡点重复或顺序冲突，就拒绝保存当前选择。 */ (issue) => issue.includes('取卡冲突')))
    throw Error('上下班卡点顺序无效或同一卡点被重复采用，请重新选择。')
  return {
    ...next,
    punchAudit: [...(w.punchAudit ?? []), {
      at: new Date().toISOString(), employee, date, node, ...key, mode: effective.rules.mode,
      reason: reason.trim(), before: punchAtNode(oldDay,node) ? { ...punchAtNode(oldDay,node)! } : null,
      after: punchAtNode(day,node) ? { ...punchAtNode(day,node)! } : null,
      action: punchId === null ? '恢复自动' : '选卡',
    }],
  }
}
