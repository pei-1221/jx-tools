import type { AttendanceWorkspace, DayResult } from './types.ts'
import { isRestDate } from './calendar.ts'
import { leaveTypes } from './types.ts'
import { halfDaySegments, shiftSegments } from './day-schedule.ts'
import { intersect, length, seconds } from './time.ts'

export const dayCountHeaders = [
  '应出勤天数', '出勤天数', '休假合计天数', '一般请假天数', '年假天数',
  '调休天数', '病假天数', '事假天数', '其他假天数', '因公外出天数',
  '登记旷工天数', '休息天数', '待确认半天数',
]

/** Each half-day gets at most one category; mixed time remains unallocated. */
export function dayCountResult(day: DayResult, w: AttendanceWorkspace) {
  const pending: number[] = []
  const counts = Array<number>(dayCountHeaders.length).fill(0)
  counts[0] = isRestDate(day.date, w.rules) ? 0 : 1
  const active = day.workingIntervals
  for (const [halfIndex, half] of halfDaySegments(w).entries()) {
    const expected = length(active.map((interval) => intersect(interval, half)))
    if (!expected) {
      counts[11] += 0.5
      continue
    }
    if (expected !== length([half])) {
      const sessionIndex = shiftSegments(w).findIndex((segment) => length([intersect(segment, half)]) > 0)
      const session = day.sessions[sessionIndex]
      const [arrival, departure] = session.selected
      const approvedRest = length(day.notes.filter((note) => note.type === '休息日确认' && note.confirmSchedule)
        .map((note) => intersect(half, [seconds(note.start), seconds(note.end)])))
      const otherArrangement = day.notes.some((note) => [...leaveTypes, '外出', '旷工'].includes(note.type) &&
        length([intersect(half, [seconds(note.start), seconds(note.end)])]) > 0)
      if (approvedRest + expected === length([half]) && !otherArrangement &&
          !session.issues.some((issue) => issue !== '半天天数待确认') && arrival && departure &&
          length(active.map((interval) => intersect(intersect(interval, half), [arrival.seconds, departure.seconds]))) > 0) {
        counts[1] += 0.5
        continue
      }
      counts[12]++
      pending.push(halfIndex)
      continue
    }
    const recorded = [...leaveTypes, '外出', '旷工'].map((type) => ({
      type,
      duration: length(day.notes.filter((note) => note.type === type)
        .map((note) => intersect(half, [seconds(note.start), seconds(note.end)]))),
    })).filter((entry) => entry.duration > 0)
    if (recorded.length) {
      const [entry] = recorded
      if (recorded.length !== 1 || entry.duration !== expected) {
        counts[12]++
        pending.push(halfIndex)
      } else if (entry.type === '外出') {
        counts[1] += 0.5
        counts[9] += 0.5
      } else if (entry.type === '旷工') {
        counts[10] += 0.5
      } else {
        counts[2] += 0.5
        counts[3 + leaveTypes.indexOf(entry.type as typeof leaveTypes[number])] += 0.5
      }
      continue
    }
    const sessionIndex = shiftSegments(w).findIndex((segment) => length([intersect(segment, half)]) > 0)
    if (day.sessions[sessionIndex].issues.some((issue) => issue !== '半天天数待确认')) {
      counts[12]++
      pending.push(halfIndex)
    } else {
      counts[1] += 0.5
    }
  }
  return { counts, pending }
}

export function countDay(day: DayResult, w: AttendanceWorkspace): number[] {
  return dayCountResult(day, w).counts
}

export function dayCountRows(days: DayResult[], w: AttendanceWorkspace): number[] {
  return days.reduce((total, day) => {
    const values = countDay(day, w)
    return total.map((value, index) => value + values[index])
  }, Array<number>(dayCountHeaders.length).fill(0))
}
