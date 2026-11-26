import { employeeWorkspace } from './roster.ts'
import type { AttendanceWorkspace, Employee, Supplement } from './types.ts'
import { validateScheduleRecord } from './day-schedule.ts'
import { validateSupplements } from './rules.ts'
/** 新增或修改员工补充记录。先校验排班、月份及相互重叠的时段，再一并生成记录和审计历史。 */
export function saveSupplement(
  w: AttendanceWorkspace,
  note: Supplement,
  employees: Employee[],
  month: string
): AttendanceWorkspace {
  validateScheduleRecord(employeeWorkspace(w,employees,note.employee,note.date), note)
  const before = w.supplements.find(/* 按记录编号定位修改前内容，供修改日志保留原值。 */ (n) => n.id === note.id)
  const supplements = before
    ? w.supplements.map(/* 编辑时替换同一编号的记录，保留其他员工的登记。 */ (n) => (n.id === note.id ? note : n))
    : [...w.supplements, note]
  if (!note.date.startsWith(month + '-')) throw Error('补充记录须属于当前考勤月份。')
  validateSupplements(
    supplements.filter(/* 只拿当前月份的登记做同月校验，保留其他月已存数据。 */ (item) => item.date.startsWith(month + '-')),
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
/** 凭记录编号和必填原因撤销登记，生成可追溯的删除日志。 */
export function removeSupplement(
  w: AttendanceWorkspace,
  id: string,
  reason: string
): AttendanceWorkspace {
  const before = w.supplements.find(/* 先取到被撤销的原始登记，供审计追溯。 */ (n) => n.id === id)
  if (!before || !reason.trim()) throw Error('删除补充记录须填写原因。')
  return {
    ...w,
    supplements: w.supplements.filter(/* 生成剔除目标记录后的新列表，旧工作区仍可作为恢复依据。 */ (n) => n.id !== id),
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
