import { workSegments } from './day-schedule.ts'
import { intersect, seconds, type Interval } from './time.ts'
import type { Rules, SourcePunch } from './types.ts'

export type RosterSegment = { kind: 'work' | 'rest'; start: string; end: string; until?: string }
export type RosterPunchWindow = {
  span: Interval
  parent: number
  from: number
  arrivalTo: number
  until: number
  originalNoon: boolean
  key: string
}

/** 每段必须有效且首尾相接；上班段另存离岗取卡截止时刻。 */
export function validateRosterSegments(segments: RosterSegment[]) {
  if (!Array.isArray(segments) || !segments.length) throw Error('请至少保留一个时段。')
  let previousEnd: number | undefined
  for (const [index, segment] of segments.entries()) {
    const label = '第 ' + (index + 1) + ' 时段'
    if (!segment || !['work', 'rest'].includes(segment.kind) || !segment.start || !segment.end)
      throw Error(label + '请填写类型和起止时间。')
    const start = seconds(segment.start), end = seconds(segment.end)
    if (start >= end) throw Error(label + '结束时间须晚于开始时间。')
    if (previousEnd !== undefined && start !== previousEnd) throw Error(label + '须与上一段结束时间衔接，请检查重叠或空档。')
    if (segment.kind === 'work' && (!segment.until || seconds(segment.until) < end))
      throw Error(label + '正常下班取卡终点须等于或晚于下班时间。')
    previousEnd = end
  }
}

/** 将指定日期的时段裁剪到计薪班次，午休不计作排休或上班。 */
export function rosterSpans(segments: RosterSegment[], rules: Rules) {
  const paid = workSegments(rules)
  return segments.flatMap(segment => {
    const bounds: Interval = [seconds(segment.start), seconds(segment.end)]
    return paid.map(band => ({kind: segment.kind, span: intersect(band, bounds)}))
      .filter(({span}) => span[1] > span[0])
  })
}

/** 表格和编辑器共享实际工作和排休分钟数。 */
export function rosterSegmentMinutes(segments: RosterSegment[], rules: Rules) {
  const totals = {work: 0, rest: 0}
  for (const {kind, span} of rosterSpans(segments, rules)) totals[kind] += (span[1] - span[0]) / 60
  return totals
}

/** 两卡班跨午休仍取一对卡；四卡班在原中午边界分别按各自的取卡窗口处理。 */
export function rosterPunchWindows(segments: RosterSegment[], rules: Rules, base: Interval[]): RosterPunchWindow[] {
  const windows: RosterPunchWindow[] = []
  for (const segment of segments.filter(item => item.kind === 'work')) {
    const spans = rosterSpans([segment], rules)
    const end = seconds(segment.end)
    for (const [parent, band] of base.entries()) {
      const pieces = spans.map(({span}) => intersect(span, band)).filter(([a, b]) => b > a)
      if (!pieces.length) continue
      const span: Interval = [pieces[0][0], pieces.at(-1)![1]]
      const atStart = span[0] === band[0], atEnd = span[1] === band[1]
      const point = rules.points[parent === 0 ? 0 : 2]
      const from = atStart ? Math.min(span[0], seconds(parent === 0 ? point.from : rules.noonFrom)) : span[0]
      const arrivalTo = atStart ? Math.min(span[1], seconds(parent === 0 ? point.to : rules.noonTo)) : span[1]
      const noon = rules.mode === 'four' && parent === 0
      let until = span[1]
      if (span[1] === end) until = seconds(segment.until!)
      else if (atEnd) until = seconds(noon ? rules.noonTo : rules.points[3].to)
      windows.push({span, parent, from, arrivalTo, until, originalNoon: noon && span[1] < end && atEnd, key: [...span, until].join('/')})
    }
  }
  return windows
}

/** 根据计入出勤的区间选择打卡证据，相邻段不重复使用同一张卡。原始记录已按时刻排序。 */
export function pickRosterPunches(windows: RosterPunchWindow[], records: SourcePunch[], rules: Rules, required: Interval[]) {
  const pairs: (SourcePunch | null)[] = []
  let previous: SourcePunch | null = null
  for (const window of windows) {
    const [start, end] = window.span
    if (!required.some(([a, b]) => Math.min(b, end) > Math.max(a, start))) {
      pairs.push(null, null)
      continue
    }
    const afternoon = window.parent === 1 && rules.mode === 'four' && start === seconds(rules.points[2].scheduled)
    const lower: number = previous ? Math.max(window.from, previous.seconds + (afternoon ? rules.gapMinutes * 60 : 1)) : window.from
    const arrival: SourcePunch | null = records.find(p => p.seconds >= lower && p.seconds < end && Math.floor(p.seconds / 60) <= Math.floor(window.arrivalTo / 60)) ?? null
    const normal = records.filter(p => p.seconds >= end && Math.floor(p.seconds / 60) <= Math.floor(window.until / 60))
    const early: SourcePunch[] = arrival ? records.filter(p => p.seconds > arrival.seconds && p.seconds >= start && p.seconds < end) : []
    const departure: SourcePunch | null = (window.originalNoon ? normal[0] : normal.at(-1)) ?? (early.length === 1 ? early[0] : null)
    pairs.push(arrival, departure)
    previous = departure
  }
  return pairs
}
