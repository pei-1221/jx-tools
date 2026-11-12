import type {
  DayStatus,
  SessionResult,
  SourcePunch,
  Supplement,
} from './types.ts'
import { attendanceLabel } from './types.ts'
import { intersect, length, seconds } from './time.ts'
import type { Interval } from './time.ts'

export type SessionMetrics = {
  workedSeconds: number
  lateSeconds: number
  earlySeconds: number
  issues: string[]
}

/** Classify the same confirmed segments used by the day calculator. Never select punches again. */
export function makeSessions(
  segments: Interval[],
  metrics: SessionMetrics[],
  selected: (SourcePunch | null)[],
  notes: Supplement[],
  rest: boolean,
  dayIssues: string[],
  working?: Interval[],
  restIssues?: string[][]
): SessionResult[] {
  return segments.map((segment, index) => {
    const m = metrics[index]
    const active = working?.map((interval) => intersect(segment, interval)) ?? (rest ? [] : [segment])
    const sessionRest = !length(active)
    const overlap = (note: Supplement) =>
      length([intersect(segment, [seconds(note.start), seconds(note.end)])])
    const relevant = notes.filter((note) => overlap(note) > 0)
    const duration = (test: (note: Supplement) => boolean) =>
      sessionRest
        ? 0
        : length(
            relevant
              .filter(test)
              .flatMap((note) => active.map((interval) =>
                intersect(interval, [seconds(note.start), seconds(note.end)])))

          )
    const businessSeconds = duration((note) => note.type === '外出')
    const leaveSeconds = duration(
      (note) => note.type !== '外出' && note.type !== '旷工'
    )
    const statuses: DayStatus[] = sessionRest
      ? ['休息']
      : relevant.map((note) => note.type as DayStatus)
    const issues = restIssues
      ? [...m.issues, ...restIssues[index]]
      : sessionRest ? dayIssues.filter((issue) => issue.startsWith('休息日')) : [...m.issues]
    if (!sessionRest) {
      if (m.issues.some((issue) => issue.includes('缺卡')))
        statuses.push('缺卡')
      if (m.lateSeconds) statuses.push('迟到')
      if (m.earlySeconds) statuses.push('早退')
    }
    if (issues.length) statuses.push('待核对')
    if (!statuses.length) statuses.push('正常')
    const pair = segments.length === 1 ? [0, 3] : index === 0 ? [0, 1] : [2, 3]
    return {
      label: segments.length === 1 ? '全天' : index === 0 ? '上午' : '下午',
      scheduled: segment,
      selected: [selected[pair[0]], selected[pair[1]]],
      statuses: [...new Set(statuses)],
      partialStatuses: sessionRest
        ? []
        : [
            ...new Set(
              relevant
                .filter((note) => overlap(note) < length([segment]))
                .map((note) => note.type as DayStatus)
            ),
          ],
      issues,
      pending: issues.length > 0,
      expectedSeconds: length(active),
      workedSeconds: m.workedSeconds,
      businessSeconds,
      leaveSeconds,
      recognizedSeconds: m.workedSeconds + businessSeconds,
      lateSeconds: m.lateSeconds,
      earlySeconds: m.earlySeconds,
    }
  })
}

export function sessionStatusText(session: SessionResult): string {
  return session.statuses
    .map(
      (status) =>
        attendanceLabel(status) +
        (session.partialStatuses.includes(status) ? '（部分时段）' : '')
    )
    .join(' / ')
}

export function sessionSymbol(
  session: SessionResult,
  symbols: Record<DayStatus, string>,
  showRestPending = true
): string {
  return session.statuses
    .filter(
      (status) =>
        status !== '待核对' ||
        session.statuses.length === 1 ||
        (showRestPending && session.statuses.includes('休息'))
    )
    .map(
      (status) =>
        symbols[status] + (session.partialStatuses.includes(status) ? '*' : '')
    )
    .join('/')
}
