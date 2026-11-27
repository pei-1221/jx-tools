import { transferDayCounts } from './shift-transfer.ts'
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
/** 逐半天归类出勤、休假、外出、旷工与休息；同一半天出现混合安排或证据不足时单列待确认。 */
export function dayCountResult(day: DayResult, w: AttendanceWorkspace) {
  if(day.transferCounts)return {counts:day.transferCounts,pending:[]}
  if(day.dayRules)w={...w,rules:day.dayRules}
  return transferDayCounts(day,w,halfDaySegments(w),baseDayCount)
}
function baseDayCount(day:DayResult,w:AttendanceWorkspace){
  const pending: number[] = []
  const counts = Array<number>(dayCountHeaders.length).fill(0)
  counts[0] = isRestDate(day.date, w.rules) ? 0 : 1
  const active = day.workingIntervals
  for (const [halfIndex, half] of halfDaySegments(w).entries()) {
    const expected = length(active.map(/* 只计当天实际应出勤区间落在这个半天内的部分。 */ (interval) => intersect(interval, half)))
    if (!expected) {
      counts[11] += 0.5
      continue
    }
    if (expected !== length([half])) {
      const sessionIndex = shiftSegments(w).findIndex(/* 找到负责核对这个半天打卡的班段，两卡制可由同一班段覆盖全天。 */ (segment) => length([intersect(segment, half)]) > 0)
      const session = day.sessions[sessionIndex]
      const [arrival, departure] = session.selected
      const approvedRest = length(day.notes.filter(/* 只采纳明确改变排班的休息确认作为休息证据。 */ (note) => note.type === '休息日确认' && note.confirmSchedule)
        .map(/* 跨越午休或另一半天的休息记录只取与本半天相交的部分。 */ (note) => intersect(half, [seconds(note.start), seconds(note.end)])))
      const otherArrangement = day.notes.some(/* 核对同一半天是否还有休假、外出或旷工，避免同时记为单一出勤。 */ (note) => [...leaveTypes, '外出', '旷工'].includes(note.type) &&
        length([intersect(half, [seconds(note.start), seconds(note.end)])]) > 0)
      if (approvedRest + expected === length([half]) && !otherArrangement &&
          !session.issues.some(/* 筛出会阻断出勤判定的实质异常；天数待确认标记由此处单独处理。 */ (issue) => issue !== '半天天数待确认') && arrival && departure &&
          length(active.map(/* 在员工确有出勤义务的时段内检查真实上下班卡是否覆盖了工作时间。 */ (interval) => intersect(intersect(interval, half), [arrival.seconds, departure.seconds]))) > 0) {
        counts[1] += 0.5
        continue
      }
      counts[12]++
      pending.push(halfIndex)
      continue
    }
    const recorded = [...leaveTypes, '外出', '旷工'].map(/* 分别汇集六类休假、外出和旷工在本半天有多少有效登记时间。 */ (type) => ({
      type,
      duration: length(day.notes.filter(/* 同类补充记录合计，用于判定是否覆盖整个半天。 */ (note) => note.type === type)
        .map(/* 横跨上午和下午的登记，只计入与当前半天重合的部分。 */ (note) => intersect(half, [seconds(note.start), seconds(note.end)]))),
    })).filter(/* 与当前半天无交集的登记类型不参与归类。 */ (entry) => entry.duration > 0)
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
    const sessionIndex = shiftSegments(w).findIndex(/* 取得这个半天对应的打卡班段，沿用已计算的异常。 */ (segment) => length([intersect(segment, half)]) > 0)
    if (day.sessions[sessionIndex].issues.some(/* 缺卡等实质异常保留待确认，避免把未核实半天计入出勤。 */ (issue) => issue !== '半天天数待确认')) {
      counts[12]++
      pending.push(halfIndex)
    } else {
      counts[1] += 0.5
    }
  }
  return { counts, pending }
}

/** 返回与月报固定表头一一对应的单日天数指标。 */
export function countDay(day: DayResult, w: AttendanceWorkspace): number[] {
  return dayCountResult(day, w).counts
}

/** 将所选日期的各类天数逐列累计，保持指标顺序。 */
export function dayCountRows(days: DayResult[], w: AttendanceWorkspace): number[] {
  return days.reduce(/* 每次按相同的半天分类规则加入一日结果。 */ (total, day) => {
    const values = countDay(day, w)
    return total.map(/* 按表头列序合计，避免将待确认半天数计作出勤天数。 */ (value, index) => value + values[index])
  }, Array<number>(dayCountHeaders.length).fill(0))
}
