import type { AttendanceWorkspace, Employee, Supplement } from './types.ts'
import { validateScheduleRecord } from './day-schedule.ts'
import { validateSupplements } from './rules.ts'
export function saveSupplement(
  w: AttendanceWorkspace,
  note: Supplement,
  employees: Employee[],
  month: string
): AttendanceWorkspace {
  validateScheduleRecord(w, note)
  const before = w.supplements.find((n) => n.id === note.id)
  const supplements = before
    ? w.supplements.map((n) => (n.id === note.id ? note : n))
    : [...w.supplements, note]
  if (!note.date.startsWith(month + '-')) throw Error('补充记录须属于当前考勤月份。')
  validateSupplements(
    supplements.filter((item) => item.date.startsWith(month + '-')),
    employees,
    month
  )
  return {
    ...w,
    supplements,
    journal: [
      ...w.journal,
      {
        at: new Date().toISOString(),
        action: before ? '修改' : '新增',
        ...(before ? { before } : {}),
        after: note,
      },
    ],
  }
}
export function removeSupplement(
  w: AttendanceWorkspace,
  id: string,
  reason: string
): AttendanceWorkspace {
  const before = w.supplements.find((n) => n.id === id)
  if (!before || !reason.trim()) throw Error('删除补充记录须填写原因。')
  return {
    ...w,
    supplements: w.supplements.filter((n) => n.id !== id),
    journal: [
      ...w.journal,
      {
        at: new Date().toISOString(),
        action: '删除',
        before,
        after: { ...before, reason: '删除原因：' + reason },
      },
    ],
  }
}
