import type { AttendanceSource, AttendanceWorkspace } from './types.ts'
import { calculateWorkbench } from './calculate.ts'
import { validateWorkspace } from './rules.ts'
import { intersect, length } from './time.ts'
import { shiftSegments } from './day-schedule.ts'

export function changePunchSelection(
  source: AttendanceSource, month: string, w: AttendanceWorkspace,
  employee: string, date: string, node: number, punchId: string | null, reason: string
): AttendanceWorkspace {
  validateWorkspace(w)
  if (!reason.trim()) throw Error('请填写核实依据。')
  if (!date.startsWith(month + '-') || !source.employees.some((e) => e.id === employee) ||
      !(w.rules.mode === 'two' ? [0, 3] : [0, 1, 2, 3]).includes(node)) throw Error('员工、日期或卡点无效。')
  const oldDay = calculateWorkbench(source, month, w).find((d) => d.employee === employee && d.date === date)
  if (!oldDay) throw Error('当天记录不存在。')
  const session = w.rules.mode === 'two' ? 0 : node < 2 ? 0 : 1
  const segment = shiftSegments(w)[session]
  if (punchId !== null && !length(oldDay.workingIntervals.map((part) => intersect(part, segment))))
    throw Error('该时段无需出勤，请先核对工作安排。')
  const punch = punchId === null ? null : oldDay.punches.find((p) => p.id === punchId)
  if (punchId !== null && !punch) throw Error('请选择该员工当天已有的真实打卡。')
  const next: AttendanceWorkspace = {
    ...w,
    punchOverrides: [
      ...(w.punchOverrides ?? []).filter((p) => !(p.employee === employee && p.date === date && (p.node === node || (punchId === null && p.mode !== w.rules.mode)))),
      ...(punch ? [{ employee, date, node, mode: w.rules.mode, punch: { ...punch }, reason: reason.trim() }] : []),
    ],
  }
  const day = calculateWorkbench(source, month, next).find((d) => d.employee === employee && d.date === date)!
  if (punch && day.sessions[session].issues.some((issue) => issue.includes('取卡冲突')))
    throw Error('上下班卡点顺序无效或同一卡点被重复采用，请重新选择。')
  return {
    ...next,
    punchAudit: [...(w.punchAudit ?? []), {
      at: new Date().toISOString(), employee, date, node, mode: w.rules.mode,
      reason: reason.trim(), before: oldDay.selected[node] ? { ...oldDay.selected[node]! } : null,
      after: day.selected[node] ? { ...day.selected[node]! } : null,
      action: punchId === null ? '恢复自动' : '选卡',
    }],
  }
}
