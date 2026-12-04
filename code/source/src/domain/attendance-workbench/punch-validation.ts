import type { AttendanceWorkspace, DayResult, SourcePunch } from './types.ts'
import { validDate } from './time.ts'

/** 校验保存的卡点是否具备来源、员工和有效的当日秒数，供项目恢复与审计检查复用。 */
function validPunch(value: unknown): value is SourcePunch {
  if (!value || typeof value !== 'object') return false
  const p = value as SourcePunch
  return ['id', 'employee', 'date', 'cell', 'raw'].every(/* 验证来源卡所需的文本字段，防止恢复缺少原始定位信息的选择。 */ (key) =>
    typeof p[key as keyof SourcePunch] === 'string') && !!p.id && !!p.employee &&
    validDate(p.date) && Number.isInteger(p.seconds) && p.seconds >= 0 && p.seconds < 86400 &&
    (p.manual === undefined || typeof p.manual === 'boolean')
}

/** 按来源、员工日期、时刻及人工标识逐项检查，两条记录须代表同一次打卡。 */
export function samePunch(a: SourcePunch, b: SourcePunch): boolean {
  return a.id === b.id && a.employee === b.employee && a.date === b.date &&
    a.seconds === b.seconds && a.cell === b.cell && a.raw === b.raw && !!a.manual === !!b.manual
}

/** 常规节点 0–3 沿用原编号，指定日期的每对节点从 4 开始。 */
export function selectedPunchAt(day: DayResult, node: number) {
  return node < 4 ? day.selected[node] : day.datePunches?.[Math.floor((node - 4) / 2)]?.session.selected[node % 2]
}

export function matchesPunchNode(day: DayResult, node: number, segmentKey?: string) {
  if (!day.datePunches) return node < 4 && segmentKey === undefined
  return node >= 4 && !!segmentKey && day.datePunches[Math.floor((node - 4) / 2)]?.key === segmentKey
}

/** 校验人工取卡及审计记录的模式、去重、员工日期和前后快照，异常数据会阻止恢复。 */
export function validatePunchOverrides(w: AttendanceWorkspace): void {
  const seen = new Set<string>()
  if ((w.punchOverrides !== undefined && !Array.isArray(w.punchOverrides)) ||
      (w.punchAudit !== undefined && !Array.isArray(w.punchAudit))) throw Error('手工取卡记录结构无效。')
  for (const choice of [...(w.punchOverrides ?? []), ...(w.punchAudit ?? [])]) {
    if (!choice || typeof choice.employee !== 'string' || !choice.employee ||
        !validDate(choice.date) || !['two', 'four'].includes(choice.mode) ||
        !Number.isSafeInteger(choice.node) ||
        (choice.segmentKey === undefined
          ? !(choice.mode === 'two' ? [0, 3] : [0, 1, 2, 3]).includes(choice.node)
          : choice.node < 4 || typeof choice.segmentKey !== 'string' || !/^\d+\/\d+\/\d+$/.test(choice.segmentKey)) ||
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
        ![entry.before, entry.after].every(/* 审计快照可为空；保存的快照必须与该审计记录的员工和日期一致。 */ (p) => p === null || (validPunch(p) &&
          p.employee === entry.employee && p.date === entry.date))) throw Error('手工取卡审核记录无效。')
  }
}
