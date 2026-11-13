import { samePunch, validatePunchOverrides } from './punch-validation.ts'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  DayResult,
  DayStatus,
  SourcePunch,
} from './types.ts'
import { absenceTypes, leaveTypes } from './types.ts'
import { isRestDate } from './calendar.ts'
import { dayCountResult } from './day-counts.ts'
import { shiftSegments, workSegments, workingIntervals, validateScheduleRecord } from './day-schedule.ts'
import { makeSessions } from './sessions.ts'
import { validateRules, validateSupplements } from './rules.ts'
import { intersect, length, monthDates, seconds, subtract } from './time.ts'
import type { Interval } from './time.ts'

export function calculateWorkbench(
  source: AttendanceSource,
  month: string,
  workspace: AttendanceWorkspace
): DayResult[] {
  if (source.issues.length)
    throw Error('导入存在未解决问题，请先修正或确认年月后重新读取。')
  if (!source.employees.length) throw Error('未识别到本月员工，请检查数据源。')
  validateRules(workspace.rules)
  validatePunchOverrides(workspace)
  const activeNotes = workspace.supplements.filter((note) =>
    note.date.startsWith(month + '-')
  )
  validateSupplements(activeNotes, source.employees, month)
  activeNotes.forEach((note) => validateScheduleRecord(workspace, note))
  const r = workspace.rules, dates = monthDates(month)
  const baseSegments = shiftSegments(workspace)
  const punches = [
    ...source.punches,
    ...activeNotes
      .filter((n) => n.type === '补卡')
      .map((n) => ({
        id: 'manual:' + n.id,
        employee: n.employee,
        date: n.date,
        seconds: seconds(n.start),
        cell: '人工补卡',
        raw: n.reason,
        manual: true,
      })),
  ]
  const index = new Map<string, SourcePunch[]>()
  for (const p of punches) {
    const key = p.employee + '|' + p.date
    const list = index.get(key) ?? []
    list.push(p)
    index.set(key, list)
  }
  return source.employees.flatMap((employee) =>
    dates.map((date) => {
      const records = (index.get(employee.id + '|' + date) ?? [])
        .slice()
        .sort((a, b) => a.seconds - b.seconds || a.id.localeCompare(b.id))
      const notes = activeNotes.filter(
        (n) => n.employee === employee.id && n.date === date
      )
      const calendarRest = isRestDate(date, r)
      const active = workingIntervals(workspace, calendarRest, notes)
      const rest = !length(active)
      const inactive = baseSegments.flatMap((segment) => subtract(segment, active))
      const issues: string[] = [],
        statuses: DayStatus[] = [],
        selected: (SourcePunch | null)[] = [null, null, null, null]
      const absence = notes.filter((n) =>
        (absenceTypes as readonly string[]).includes(n.type)
      )
      const cuts: Interval[] = [...inactive, ...absence.map((n): Interval => [
        seconds(n.start), seconds(n.end),
      ])]
      const leave = absence
        .filter((n) => n.type !== '外出' && n.type !== '旷工')
        .map((n) => [seconds(n.start), seconds(n.end)] as Interval)
      const businessSeconds = rest
        ? 0
        : length(
            active.flatMap((segment) =>
              absence
                .filter((n) => n.type === '外出')
                .map((n) =>
                  intersect(segment, [seconds(n.start), seconds(n.end)])
                )
            )
          )
      const leaveByTypeSeconds = Object.fromEntries(
        leaveTypes.map((type) => [
          type,
          rest
            ? 0
            : length(
                active.flatMap((segment) =>
                  absence
                    .filter((n) => n.type === type)
                    .map((n) =>
                      intersect(segment, [seconds(n.start), seconds(n.end)])
                    )
                )
              ),
        ])
      ) as DayResult['leaveByTypeSeconds']
      let workedSeconds = 0,
        lateSeconds = 0,
        earlySeconds = 0,
        confirmedSegments = 0,
        overtimeSeconds = 0
      const sessionMetrics = baseSegments.map(() => ({
        workedSeconds: 0,
        lateSeconds: 0,
        earlySeconds: 0,
        issues: [] as string[],
      }))
      const eligible = (from: string, to: string) =>
        records.filter(
          (p) =>
            Math.floor(p.seconds / 60) >= Math.floor(seconds(from) / 60) &&
            Math.floor(p.seconds / 60) <= Math.floor(seconds(to) / 60)
        )
      if (!rest) {
        selected[0] = eligible(r.points[0].from, r.points[0].to)[0] ?? null
        selected[3] = eligible(r.points[3].from, r.points[3].to).at(-1) ?? null
        if (r.mode === 'four') {
          const noon = eligible(r.noonFrom, r.noonTo)
          const morningRemaining = subtract(baseSegments[0], cuts),
            afternoonRemaining = subtract(baseSegments[1], cuts)
          const morningRequired =
            !!morningRemaining.length &&
            morningRemaining.at(-1)![1] === baseSegments[0][1]
          const afternoonRequired =
            !!afternoonRemaining.length &&
            afternoonRemaining[0][0] === baseSegments[1][0]
          if (morningRequired) selected[1] = noon[0] ?? null
          if (afternoonRequired) {
            // When morning is fully excused, select first noon card for afternoon.
            selected[2] = selected[1]
              ? (noon.find(
                  (p) => p.seconds >= selected[1]!.seconds + r.gapMinutes * 60
                ) ?? null)
              : (noon[0] ?? null)
          }
        }
        for (const override of workspace.punchOverrides ?? []) {
          if (override.employee !== employee.id || override.date !== date) continue
          const punch = records.find((p) => samePunch(p, override.punch))
          if (override.mode !== r.mode || !punch) {
            const message = '手工取卡依据已变更，请重新选择或恢复自动取卡'
            issues.push(message)
            sessionMetrics.forEach((metric) => metric.issues.push(message))
            continue
          }
          selected[override.node] = punch
        }
        const nodePairs =
          r.mode === 'four'
            ? [
                [0, 1],
                [2, 3],
              ]
            : [[0, 3]]
        nodePairs.forEach(([i, j], segmentIndex) => {
          const segment = baseSegments[segmentIndex],
            required = subtract(segment, cuts)
          if (sessionMetrics[segmentIndex].issues.length) return
          if (!required.length) {
            selected[i] = selected[j] = null
            return
          }
          const first = required[0][0],
            last = required.at(-1)![1]
          // Leave covering a scheduled edge excuses that edge, without inventing a punch.
          const waiveIn = first > segment[0],
            waiveOut = last < segment[1]
          const arrival = selected[i],
            departure = selected[j]
          const reused = [arrival, departure].some(
            (p) =>
              p &&
              selected.some(
                (q, k) => k !== i && k !== j && q?.seconds === p.seconds
              )
          )
          if (
            reused ||
            (arrival && departure && arrival.seconds >= departure.seconds)
          ) {
            const issue =
              (r.mode === 'two'
                ? '班次'
                : segmentIndex === 0
                  ? '上午'
                  : '下午') + '取卡冲突或顺序无效'
            issues.push(issue)
            sessionMetrics[segmentIndex].issues.push(issue)
            return
          }
          if ((!arrival && !waiveIn) || (!departure && !waiveOut)) {
            const issue =
              (r.mode === 'two'
                ? '班次'
                : segmentIndex === 0
                  ? '上午'
                  : '下午') + '缺卡'
            issues.push(issue)
            sessionMetrics[segmentIndex].issues.push(issue)
            return
          }
          const a = arrival ? Math.max(first, arrival.seconds) : first,
            b = departure ? Math.min(last, departure.seconds) : last
          const worked = length(
            required.map((interval) => intersect(interval, [a, b]))
          )
          workedSeconds += worked
          sessionMetrics[segmentIndex].workedSeconds = worked
          confirmedSegments++
          const late = Math.max(0, (arrival?.seconds ?? first) - first),
            early = Math.max(0, last - (departure?.seconds ?? last))
          const grace = r.graceMinutes * 60
          if (late > grace) {
            sessionMetrics[segmentIndex].lateSeconds =
              r.lateMode === 'scheduled' ? late : late - grace
            lateSeconds += sessionMetrics[segmentIndex].lateSeconds
          }
          if (early > grace) {
            sessionMetrics[segmentIndex].earlySeconds =
              r.earlyMode === 'scheduled' ? early : early - grace
            earlySeconds += sessionMetrics[segmentIndex].earlySeconds
          }
        })
        if (
          !records.length &&
          baseSegments.some((s) => subtract(s, cuts).length)
        )
          issues.push('工作日无打卡，需人工核对，不自动认定旷工')
        if (issues.some((s) => s.includes('缺卡') || s.includes('无打卡')))
          statuses.push('缺卡')
        if (lateSeconds) statuses.push('迟到')
        if (earlySeconds) statuses.push('早退')
      }
      const restIssues = baseSegments.map((segment) => {
        const duty = r.mode === 'two' && r.lunch?.enabled
          ? workSegments(r).map((part) => intersect(segment, part)).filter(([a, b]) => b > a)
          : [segment]
        const remainingRest = duty.flatMap((part) => subtract(part, active))
          .flatMap((interval) => subtract(interval, notes
            .filter((note) => note.type === '休息日确认')
            .map((note): Interval => [seconds(note.start), seconds(note.end)])))
        const hasRest = length(remainingRest) > 0
        const messages: string[] = []
        if (!hasRest) return messages
        if (absence.some((n) => !n.confirmSchedule && n.type === '外出'))
          messages.push('休息日登记因公外出，请核对工作日历；不自动计工时或加班')
        if (absence.some((n) => !n.confirmSchedule && n.type !== '外出' && n.type !== '旷工'))
          messages.push('休息日登记休假，不计休假时长，请核对工作日历')
        const cards = active.length
          ? records.some((p) => remainingRest.some(([a, b]) => p.seconds >= a && p.seconds <= b))
          : records.length > 0
        if (cards) messages.push('休息日有打卡，待人工审核')
        return messages
      })
      if (rest) statuses.push('休息')
      issues.push(...new Set(restIssues.flat()))
      for (const note of absence) {
        if (
          !rest &&
          active.some(
            (segment) =>
              length([
                intersect(segment, [seconds(note.start), seconds(note.end)]),
              ]) > 0
          )
        )
          statuses.push(note.type as DayStatus)
      }
      for (const note of notes.filter((n) => n.type === '加班')) {
        const a = seconds(note.start),
          b = seconds(note.end)
        const evidence = records.filter((p) => p.seconds >= a && p.seconds <= b)
        if (
          evidence.length < 2 ||
          evidence[0].seconds === evidence.at(-1)!.seconds
        ) {
          issues.push('登记加班缺少起止打卡依据')
          continue
        }
        const outer: Interval = [evidence[0].seconds, evidence.at(-1)!.seconds]
        const candidate = rest
          ? [intersect([a, b], outer)]
          : subtract(intersect([a, b], outer), baseSegments)
        overtimeSeconds += length(candidate)
        if (outer[0] > a || outer[1] < b)
          issues.push('加班登记与打卡未完整覆盖，仅列有据时长')
        if (length(candidate)) statuses.push('加班')
      }
      if (issues.length) statuses.push('待核对')
      if (!statuses.length) statuses.push('正常')
      const used = new Set(
        selected.filter((p): p is SourcePunch => !!p).map((p) => p.id)
      )
      const result: DayResult = {
        employee: employee.id,
        date,
        rest,
        workingIntervals: active,
        sessions: makeSessions(
          baseSegments,
          sessionMetrics,
          selected,
          absence,
          rest,
          issues,
          active,
          restIssues
        ),
        punches: records,
        selected,
        unused: records
          .filter((p) => !used.has(p.id))
          .map((p) => ({
            punch: p,
            reason: selected.some((q) => q?.seconds === p.seconds)
              ? '相同时间重复打卡，保留原记录'
              : r.mode === 'four' &&
                  selected[1] &&
                  p.seconds > selected[1].seconds &&
                  p.seconds < selected[1].seconds + r.gapMinutes * 60
                ? '不足中午最小间隔'
                : '未被当前取卡规则采用，保留原记录',
          })),
        statuses: [...new Set(statuses)],
        issues,
        notes,
        expectedSeconds: length(active),
        workedSeconds,
        businessSeconds,
        recognizedSeconds: workedSeconds + businessSeconds,
        leaveByTypeSeconds,
        absenceSeconds: rest
          ? 0
          : length(
              active.flatMap((s) =>
                absence
                  .filter((n) => n.type !== '外出')
                  .map((n) => intersect(s, [seconds(n.start), seconds(n.end)]))
              )
            ),
        leaveSeconds: rest
          ? 0
          : length(
              active.flatMap((s) => leave.map((c) => intersect(s, c)))
            ),
        overtimeSeconds,
        lateSeconds,
        earlySeconds,
        confirmedSegments,
        pending: issues.length > 0,
      }
      for (const index of notes.some((note) => note.confirmSchedule) ? dayCountResult(result, workspace).pending : []) {
        const session = result.sessions[r.mode === 'four' ? index : 0]
        if (session.pending) continue
        session.pending = true
        session.issues.push('半天天数待确认')
        session.statuses.push('待核对')
        result.pending = true
        if (!result.issues.includes('半天天数待确认')) result.issues.push('半天天数待确认')
        if (!result.statuses.includes('待核对')) result.statuses.push('待核对')
      }
      return result
    })
  )
}
