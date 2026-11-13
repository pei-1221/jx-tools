import type { AttendanceWorkspace, SourcePunch } from './types.ts'
import { validDate } from './time.ts'

function validPunch(value: unknown): value is SourcePunch {
  if (!value || typeof value !== 'object') return false
  const p = value as SourcePunch
  return ['id', 'employee', 'date', 'cell', 'raw'].every((key) =>
    typeof p[key as keyof SourcePunch] === 'string') && !!p.id && !!p.employee &&
    validDate(p.date) && Number.isInteger(p.seconds) && p.seconds >= 0 && p.seconds < 86400 &&
    (p.manual === undefined || typeof p.manual === 'boolean')
}

export function samePunch(a: SourcePunch, b: SourcePunch): boolean {
  return a.id === b.id && a.employee === b.employee && a.date === b.date &&
    a.seconds === b.seconds && a.cell === b.cell && a.raw === b.raw && !!a.manual === !!b.manual
}

export function validatePunchOverrides(w: AttendanceWorkspace): void {
  const seen = new Set<string>()
  if ((w.punchOverrides !== undefined && !Array.isArray(w.punchOverrides)) ||
      (w.punchAudit !== undefined && !Array.isArray(w.punchAudit))) throw Error('手工取卡记录结构无效。')
  for (const choice of [...(w.punchOverrides ?? []), ...(w.punchAudit ?? [])]) {
    if (!choice || typeof choice.employee !== 'string' || !choice.employee ||
        !validDate(choice.date) || !['two', 'four'].includes(choice.mode) ||
        !Number.isInteger(choice.node) || ![0, 1, 2, 3].includes(choice.node) ||
        (choice.mode === 'two' && ![0, 3].includes(choice.node)) ||
        typeof choice.reason !== 'string' || !choice.reason.trim()) throw Error('手工取卡记录结构无效。')
  }
  for (const choice of w.punchOverrides ?? []) {
    const key = [choice.employee, choice.date, choice.node].join('|')
    if (seen.has(key) || !validPunch(choice.punch) || choice.punch.employee !== choice.employee ||
        choice.punch.date !== choice.date) throw Error('手工取卡来源无效或重复。')
    seen.add(key)
  }
  for (const entry of w.punchAudit ?? []) {
    if (typeof entry.at !== 'string' || !Number.isFinite(Date.parse(entry.at)) ||
        !['选卡', '恢复自动'].includes(entry.action) ||
        ![entry.before, entry.after].every((p) => p === null || (validPunch(p) &&
          p.employee === entry.employee && p.date === entry.date))) throw Error('手工取卡审核记录无效。')
  }
}
