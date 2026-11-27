import type { AttendanceWorkspace, Supplement, Rules } from './types.ts'
import { absenceTypes, leaveTypes } from './types.ts'
import { intersect, length, seconds, subtract } from './time.ts'
import type { Interval } from './time.ts'

/** 按实际打卡模式划定取卡班段，两卡制用一对上下班卡，四卡制用上午和下午两对。 */
export function shiftSegments(w: AttendanceWorkspace): Interval[] {
  const points = w.rules.points.map(/* 把班次的计划卡点统一为当日秒数，以便按时间比较。 */ (point) => seconds(point.scheduled))
  return w.rules.mode === 'four'
    ? [[points[0], points[1]], [points[2], points[3]]]
    : [[points[0], points[3]]]
}

/** Time counted as work, independent from how many punches are required. */
/** 计算应计工作时段；两卡制也可扣除独立设置的午休。 */
export function workSegments(r: Rules): Interval[] {
  if(r.transferParts?.length)return r.transferParts.map(p=>p.span)
  const points = r.points.map(/* 将计划时刻换算为与午休边界相同的秒数单位。 */ (point) => seconds(point.scheduled))
  if (r.mode === 'four') return [[points[0], points[1]], [points[2], points[3]]]
  return r.lunch?.enabled
    ? [[points[0], seconds(r.lunch.start)], [seconds(r.lunch.end), points[3]]]
    : [[points[0], points[3]]]
}

/** 划定天数核算用的两个半天。只有一个连续工作段时按时长平分。 */
export function halfDaySegments(w: AttendanceWorkspace): Interval[] {
  const segments = workSegments(w.rules)
  if (segments.length === 2) return segments
  const [start, end] = segments[0]
  const middle = (start + end) / 2
  return [[start, middle], [middle, end]]
}

/** 两卡制遇到休息或假期提前结束出勤时，剩余班段仍需核实离岗卡。 */
export function needsShortenedShiftDeparture(r: Rules, last: number, end: number, notes: Supplement[]): boolean {
  if (r.mode !== 'two' || last >= end) return false
  const remaining = workSegments(r).map(/* 取工作段与末次打卡后区间的交集。 */ part => intersect(part, [last, end]))
  return notes.some(/* 检查已登记休息或请假是否覆盖剩余时段。 */ note => {
    if (note.type !== '休息日确认' && !leaveTypes.some(/* 识别已配置的请假类型。 */ type => type === note.type)) return false
    const period: Interval = [seconds(note.start), seconds(note.end)]
    return remaining.some(/* 判断登记时段与剩余工作时间是否相交。 */ part => length([intersect(part, period)]) > 0)
  })
}

/** New explicitly confirmed records affect only this employee and intersecting half-days. */
/** 计算指定员工当天的实际应出勤区间。个人休息确认要扣除，休息日只有明确确认排班的半天才转为上班。 */
export function workingIntervals(
  w: AttendanceWorkspace,
  calendarRest: boolean,
  notes: Supplement[]
): Interval[] {
  const rest = notes.filter(/* 收集会减少员工当天应出勤的休息登记。 */ (note) => note.type === '休息日确认')
    .map(/* 把批准休息的起止转换成可直接扣减的时间区间。 */ (note): Interval => [seconds(note.start), seconds(note.end)])
  return halfDaySegments(w).flatMap(/* 每个半天单独决定是否需要出勤，避免上午确认连带改变下午。 */ (half) => {
    const confirmed = notes.some(/* 只有影响排班且与本半天相交的出勤、休假等登记才生效。 */ (note) => note.confirmSchedule &&
      ((absenceTypes as readonly string[]).includes(note.type) || note.type === '确认出勤') &&
      length([intersect(half, [seconds(note.start), seconds(note.end)])]) > 0)
    return !calendarRest || confirmed ? subtract(half, rest) : []
  })
}

/** 确认排班时检查登记是否与工作段相交，确认休息还须在班次边界内，否则拒绝保存。 */
export function validateScheduleRecord(w: AttendanceWorkspace, note: Supplement): void {
  if (!note.confirmSchedule || note.type === '补卡' || note.type === '加班') return
  const start = seconds(note.start), end = seconds(note.end)
  const segments = workSegments(w.rules)
  if (!length(segments.map(/* 逐班段计算登记的有效交集，用于拒绝完全落在班外的安排。 */ (segment) => intersect(segment, [start, end]))))
    throw new Error('登记时间未覆盖班次，请填写需要处理的工作时间。')
  if (note.type === '休息日确认' && (start < segments[0][0] || end > segments.at(-1)![1]))
    throw new Error('确认休息请填写班次范围内的开始、结束时间。')
}

/** 向操作者说明这条登记将改变哪些半天的工作安排。 */
export function scheduleChangeText(
  w: AttendanceWorkspace, calendarRest: boolean, note: Supplement
): string {
  if (note.type === '休息日确认') return '按填写范围确认休息'
  if (note.type === '确认出勤') return '确认已有打卡属于出勤，按现有规则取卡'
  if (!calendarRest || !note.confirmSchedule ||
      !(absenceTypes as readonly string[]).includes(note.type)) return '沿用原工作日历'
  const labels = halfDaySegments(w).flatMap(/* 只列入与登记时段确有交集的上半天或下半天。 */ (half, i) =>
    length([intersect(half, [seconds(note.start), seconds(note.end)])])
      ? [i === 0 ? '上半天' : '下半天'] : [])
  return labels.length ? labels.join('、') + '改为该员工应出勤' : '登记时间不在班次内'
}
