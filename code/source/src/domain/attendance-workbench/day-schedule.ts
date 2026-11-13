import type { AttendanceWorkspace, Supplement, Rules } from './types.ts'
import { absenceTypes } from './types.ts'
import { intersect, length, seconds, subtract } from './time.ts'
import type { Interval } from './time.ts'

export function shiftSegments(w: AttendanceWorkspace): Interval[] {
  const points = w.rules.points.map((point) => seconds(point.scheduled))
  return w.rules.mode === 'four'
    ? [[points[0], points[1]], [points[2], points[3]]]
    : [[points[0], points[3]]]
}

/** Time counted as work, independent from how many punches are required. */
export function workSegments(r: Rules): Interval[] {
  const points = r.points.map((point) => seconds(point.scheduled))
  if (r.mode === 'four') return [[points[0], points[1]], [points[2], points[3]]]
  return r.lunch?.enabled
    ? [[points[0], seconds(r.lunch.start)], [seconds(r.lunch.end), points[3]]]
    : [[points[0], points[3]]]
}

export function halfDaySegments(w: AttendanceWorkspace): Interval[] {
  const segments = workSegments(w.rules)
  if (segments.length === 2) return segments
  const [start, end] = segments[0]
  const middle = (start + end) / 2
  return [[start, middle], [middle, end]]
}

/** New explicitly confirmed records affect only this employee and intersecting half-days. */
export function workingIntervals(
  w: AttendanceWorkspace,
  calendarRest: boolean,
  notes: Supplement[]
): Interval[] {
  const rest = notes.filter((note) => note.type === '休息日确认')
    .map((note): Interval => [seconds(note.start), seconds(note.end)])
  return halfDaySegments(w).flatMap((half) => {
    const confirmed = notes.some((note) => note.confirmSchedule &&
      ((absenceTypes as readonly string[]).includes(note.type) || note.type === '确认出勤') &&
      length([intersect(half, [seconds(note.start), seconds(note.end)])]) > 0)
    return !calendarRest || confirmed ? subtract(half, rest) : []
  })
}

export function validateScheduleRecord(w: AttendanceWorkspace, note: Supplement): void {
  if (!note.confirmSchedule || note.type === '补卡' || note.type === '加班') return
  const start = seconds(note.start), end = seconds(note.end)
  const segments = workSegments(w.rules)
  if (!length(segments.map((segment) => intersect(segment, [start, end]))))
    throw new Error('登记时间未覆盖班次，请填写需要处理的工作时间。')
  if (note.type === '休息日确认' && (start < segments[0][0] || end > segments.at(-1)![1]))
    throw new Error('确认休息请填写班次范围内的开始、结束时间。')
}

export function scheduleChangeText(
  w: AttendanceWorkspace, calendarRest: boolean, note: Supplement
): string {
  if (note.type === '休息日确认') return '按填写范围确认休息'
  if (note.type === '确认出勤') return '确认已有打卡属于出勤，按现有规则取卡'
  if (!calendarRest || !note.confirmSchedule ||
      !(absenceTypes as readonly string[]).includes(note.type)) return '沿用原工作日历'
  const labels = halfDaySegments(w).flatMap((half, i) =>
    length([intersect(half, [seconds(note.start), seconds(note.end)])])
      ? [i === 0 ? '上半天' : '下半天'] : [])
  return labels.length ? labels.join('、') + '改为该员工应出勤' : '登记时间不在班次内'
}
