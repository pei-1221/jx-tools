import type { AttendanceWorkspace, SourcePunch, Supplement } from './types.ts'
import type { Interval } from './time.ts'
import { intersect, length, seconds, showTime, subtract } from './time.ts'
import { needsShortenedShiftDeparture, shiftSegments } from './day-schedule.ts'

/** Explain the existing selection result without selecting cards or changing hours. */
/** 结合当前取卡规则说明原始记录未被采用的原因。 */
export function unusedPunchReason(
  punch: SourcePunch, w: AttendanceWorkspace, selected: (SourcePunch | null)[],
  active: Interval[], cuts: Interval[], notes: Supplement[], calendarRest: boolean
): string {
  const r = w.rules
  /** 按界面格式显示卡点时间。 */
  const stamp = (n: number) => showTime(n).replace(/:00$/, '')
  if (!length(active)) return notes.some(/* 检查是否存在满足“类型等于“休息日确认””的记录。 */ n => n.type === '休息日确认')
    ? '当天已确认休息，无需采用上下班卡；原记录保留'
    : calendarRest ? '当天为规则休息日，尚未确认出勤，暂不采用上下班卡；原记录保留'
      : '当天无需要出勤的时段，不采用上下班卡；原记录保留'
  if (selected.some(/* 检查是否存在满足“seconds等于seconds”的记录。 */ q => q?.seconds === punch.seconds))
    return '相同时间已有一条打卡被采用，本条为重复记录；原记录保留'
  const segments = shiftSegments(w)
  const nodes = r.mode === 'two' ? [0, 3] : [0, 1, 2, 3]
  const labels = r.mode === 'two' ? ['上班', '', '', '下班'] : ['上午上班', '上午下班', '下午上班', '下午下班']
  /** 根据节点取出适用的取卡窗口。 */
  const window = (node: number): [string, string] => node === 1 || node === 2
    ? [r.noonFrom, r.noonTo] : [r.points[node].from, r.points[node].to]
  const candidates = nodes.filter(/* 找出可能接纳这条原始卡的节点，以解释没有采用它的原因。 */ node => {
    const [from, to] = window(node)
    const minute = Math.floor(punch.seconds / 60)
    return minute >= Math.floor(seconds(from) / 60) && minute <= Math.floor(seconds(to) / 60)
  })
  if (!candidates.length) {
    const windows = r.mode === 'two'
      ? `上班 ${r.points[0].from}—${r.points[0].to}、下班 ${r.points[3].from}—${r.points[3].to}`
      : `上午上班 ${r.points[0].from}—${r.points[0].to}、中午 ${r.noonFrom}—${r.noonTo}、下午下班 ${r.points[3].from}—${r.points[3].to}`
    return `不在任何取卡窗口内（${windows}）；原记录保留`
  }
  return candidates.map(/* 转换 candidates 中的每一项，从原时段中扣除指定区间，根据节点取出适用的取卡窗口。 */ node => {
    const segment = segments[r.mode === 'two' ? 0 : node < 2 ? 0 : 1]
    const required = subtract(segment, cuts)
    const [from, to] = window(node)
    const label = labels[node]
    if (!length(active.map(/* 核对该节点所在班段当天是否实际需要出勤。 */ part => intersect(part, segment))))
      return `${label}：该时段无需出勤，不取卡`
    if (!required.length)
      return `${label}：该班次已被休息、休假或其他已登记时段完整覆盖，无需取卡`
    const override = w.punchOverrides?.find(/* 在同员工、日期和模式下查找该节点的人工替换依据。 */ p => p.employee === punch.employee && p.date === punch.date &&
      p.node === node && p.mode === r.mode && selected[node]?.id === p.punch.id)
    if (override) return `${label}：已人工选用 ${stamp(override.punch.seconds)}`
    if (node === 2 && selected[1] && punch.seconds < selected[1].seconds + r.gapMinutes * 60) {
      return `下午上班：须比上午下班卡 ${stamp(selected[1].seconds)} 至少间隔 ${r.gapMinutes} 分钟，最早可取 ${stamp(selected[1].seconds + r.gapMinutes * 60)}`
    }
    if (selected[node]) {
      const rule = node === 3 ? '最晚' : node === 2 ? '满足中午间隔的首张' : '最早'
      return `${label}：在 ${from}—${to} 内取${rule}卡，已采用 ${stamp(selected[node]!.seconds)}`
    }
    const waived = node % 2 === 0 ? required[0][0] > segment[0] : required.at(-1)![1] < segment[1]
    if (node === 3 && needsShortenedShiftDeparture(r, required.at(-1)![1], segment[1], notes))
      return '下班：仍需核实离岗卡，请核对该条记录能否作为下班卡'
    if (waived) return `${label}：班次边缘已由休息或其他登记覆盖，无需该卡点`
    return `${label}：窗口 ${from}—${to} 内未形成有效卡点，请查看当日取卡冲突或核对问题`
  }).join('；') + '；原记录保留'
}
