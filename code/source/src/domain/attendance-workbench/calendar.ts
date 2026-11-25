import type { Rules } from './types.ts'
import { monthDates, length } from './time.ts'
import { validateRules } from './rules.ts'
import { workSegments } from './day-schedule.ts'

/** 优先使用单日休息或上班设置，其余日期按每周休息日判断。 */
export function isRestDate(date: string, rules: Rules): boolean {
  return (
    rules.restDates.includes(date) ||
    (!rules.workDates.includes(date) &&
      rules.restWeekdays.includes(new Date(date + 'T00:00:00Z').getUTCDay()))
  )
}
/** 覆盖单日工作日历；与每周排班一致时移除该日期上的例外记录。 */
export function setCalendarDate(
  rules: Rules,
  date: string,
  rest: boolean
): Rules {
  const workDates = rules.workDates.filter(/* 切换日期类型前清除原有的工作日例外。 */ (d) => d !== date),
    restDates = rules.restDates.filter(/* 切换日期类型前清除原有的休息日例外。 */ (d) => d !== date)
  const regularRest = rules.restWeekdays.includes(
    new Date(date + 'T00:00:00Z').getUTCDay()
  )
  if (rest !== regularRest) (rest ? restDates : workDates).push(date)
  return { ...rules, workDates, restDates }
}
/** 按整月日历和班次计算计划工时，员工个人的补充记录另行核算。 */
export function plannedAttendance(rules: Rules, month: string) {
  validateRules(rules)
  const dates = monthDates(month),
    workDays = dates.filter(/* 只累计日历上需要工作的日期。 */ (d) => !isRestDate(d, rules)).length
  const dailySeconds = length(workSegments(rules))
  return {
    workDays,
    restDays: dates.length - workDays,
    dailySeconds,
    expectedSeconds: dailySeconds * workDays,
  }
}
