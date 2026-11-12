import type { Rules } from './types.ts'
import { monthDates, seconds } from './time.ts'
import { validateRules } from './rules.ts'

export function isRestDate(date: string, rules: Rules): boolean {
  return (
    rules.restDates.includes(date) ||
    (!rules.workDates.includes(date) &&
      rules.restWeekdays.includes(new Date(date + 'T00:00:00Z').getUTCDay()))
  )
}
export function setCalendarDate(
  rules: Rules,
  date: string,
  rest: boolean
): Rules {
  const workDates = rules.workDates.filter((d) => d !== date),
    restDates = rules.restDates.filter((d) => d !== date)
  const regularRest = rules.restWeekdays.includes(
    new Date(date + 'T00:00:00Z').getUTCDay()
  )
  if (rest !== regularRest) (rest ? restDates : workDates).push(date)
  return { ...rules, workDates, restDates }
}
export function plannedAttendance(rules: Rules, month: string) {
  validateRules(rules)
  const dates = monthDates(month),
    workDays = dates.filter((d) => !isRestDate(d, rules)).length
  const p = rules.points.map((p) => seconds(p.scheduled))
  const dailySeconds =
    rules.mode === 'four' ? p[1] - p[0] + p[3] - p[2] : p[3] - p[0]
  return {
    workDays,
    restDays: dates.length - workDays,
    dailySeconds,
    expectedSeconds: dailySeconds * workDays,
  }
}
