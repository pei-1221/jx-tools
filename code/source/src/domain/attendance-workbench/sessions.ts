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
/** 将原始证据按规则分配到班段并计算结果。 */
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
  return segments.map(/* 转换 segments 中的每一项，计算区间序列的总时长，计算时段持续时间。 */ (segment, index) => {
    const m = metrics[index]
    const active = working?.map(/* 转换 working 中的每一项，取得两个时间区间的交集。 */ (interval) => intersect(segment, interval)) ?? (rest ? [] : [segment])
    const sessionRest = !length(active)
    /** 求时段的重叠部分。 */
    const overlap = (note: Supplement) =>
      length([intersect(segment, [seconds(note.start), seconds(note.end)])])
    const relevant = notes.filter(/* 保留满足“overlap(note)大于0”的记录。 */ (note) => overlap(note) > 0)
    /** 计算时段持续时间。 */
    const duration = (test: (note: Supplement) => boolean) =>
      sessionRest
        ? 0
        : length(
            relevant
              .filter(test)
              .flatMap(/* 按员工当天实际应出勤时段核算各项补充登记。 */ (note) => active.map(/* 只计本条登记与当前有效排班重合的区间。 */ (interval) =>
                intersect(interval, [seconds(note.start), seconds(note.end)])))

          )
    const businessSeconds = duration(/* 计算 备注的类型等于“外出”。 */ (note) => note.type === '外出')
    const leaveSeconds = duration(
      /** 计算 备注的类型不等于“外出”且备注的类型不等于“旷工”。 */
      (note) => note.type !== '外出' && note.type !== '旷工'
    )
    // 同一班段可以有多条事假记录；合并其有效区间后判断是否仍属部分时段。
    const fullPersonalLeave = !sessionRest && duration(note => note.type === '事假') === length(active)
    const statuses: DayStatus[] = sessionRest
      ? ['休息']
      : relevant.map(/* 转换 relevant 中的每一项，计算 note.type as DayStatus。 */ (note) => note.type as DayStatus)
    const issues = restIssues
      ? [...m.issues, ...restIssues[index]]
      : sessionRest ? dayIssues.filter(/* 休息班段仅保留相关的休息日核查提示。 */ (issue) => issue.startsWith('休息日')) : [...m.issues]
    if (!sessionRest) {
      if (m.issues.some(/* 检查是否存在满足“issue包含“缺卡””的记录。 */ (issue) => issue.includes('缺卡')))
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
                .filter(note => note.type === '事假'
                  ? !fullPersonalLeave
                  : overlap(note) < length([segment]))
                .map(/* 把有效登记类型映射到班段状态显示。 */ (note) => note.type as DayStatus)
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

/** 为班段生成可读状态。 */
export function sessionStatusText(session: SessionResult): string {
  return session.statuses
    .map(
      /** 转换 statuses 中的每一项，将考勤内部状态映射为展示名称。 */
      (status) =>
        attendanceLabel(status) +
        (session.partialStatuses.includes(status) ? '（部分时段）' : '')
    )
    .join(' / ')
}

/** 选择班段显示所用的考勤符号。 */
export function sessionSymbol(
  session: SessionResult,
  symbols: Record<DayStatus, string>,
  showRestPending = true
): string {
  return session.statuses
    .filter(
      /** 按班段核对状态决定是否同时展示待核对标记。 */
      (status) =>
        status !== '待核对' ||
        session.statuses.length === 1 ||
        (showRestPending && session.statuses.includes('休息'))
    )
    .map(
      /** 拼接状态符号，为只覆盖部分时段的状态加星号。 */
      (status) =>
        symbols[status] + (session.partialStatuses.includes(status) ? '*' : '')
    )
    .join('/')
}
