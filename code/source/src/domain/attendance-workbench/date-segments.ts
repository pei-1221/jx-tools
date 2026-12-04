import { workSegments } from './day-schedule.ts'
import { intersect, seconds, showTime, type Interval } from './time.ts'
import type { Rules, SourcePunch } from './types.ts'

export type DateSegment = { kind: 'work' | 'rest'; start: string; end: string; until?: string }
export type DateWindow = { span: Interval; parent: number; from: number; arrivalTo: number; until: number; originalNoon: boolean; key: string }

export function departureLimit(end: string) {
  return end ? showTime(Math.min(86399, seconds(end) + 15 * 60)).replace(/:00$/, '') : ''
}

export function validateSegments(rows: DateSegment[]) {
  if (!Array.isArray(rows) || !rows.length) throw Error('请至少保留一个时段。')
  let previous: number | undefined
  for (const [index, row] of rows.entries()) {
    const label = '第 ' + (index + 1) + ' 时段'
    if (!row || !['work', 'rest'].includes(row.kind) || !row.start || !row.end) throw Error(label + '请填写类型和起止时间。')
    const start = seconds(row.start), end = seconds(row.end)
    if (end <= start) throw Error(label + '结束时间须晚于开始时间。')
    if (previous !== undefined && start !== previous) throw Error(label + '须与上一段结束时间衔接，请检查重叠或空档。')
    if (row.kind === 'work' && (!row.until || seconds(row.until) < end)) throw Error(label + '正常下班取卡终点须等于或晚于下班时间。')
    previous = end
  }
}

export const segmentLabel = (rows: DateSegment[]) => rows.map(row =>
  (row.kind === 'work' ? '上班 ' : '排休 ') + row.start + '–' + row.end).join('、')

export function effectivePieces(rows: DateSegment[], rules: Rules) {
  return rows.flatMap(row => workSegments(rules).map(base => ({
    kind: row.kind, span: intersect(base, [seconds(row.start), seconds(row.end)])
  })).filter(piece => piece.span[1] > piece.span[0]))
}

export function dateWindows(rows: DateSegment[], rules: Rules, shifts: Interval[]): DateWindow[] {
  const windows: DateWindow[] = []
  for (const row of rows.filter(row => row.kind === 'work')) {
    const work = effectivePieces([row], rules)
    for (const [parent, shift] of shifts.entries()) {
      const pieces = work.map(piece => intersect(piece.span, shift)).filter(([a,b]) => b > a)
      if (!pieces.length) continue
      const span: Interval = [pieces[0][0], pieces.at(-1)![1]]
      const [start, end] = span, first = parent === 0
      const from = start === shift[0] ? Math.min(start, seconds(first ? rules.points[0].from : rules.noonFrom)) : start
      const arrivalTo = start === shift[0] ? Math.min(end, seconds(first ? rules.points[0].to : rules.noonTo)) : end
      const originalNoon = first && rules.mode === 'four' && end === shift[1] && end < seconds(row.end)
      const until = end === seconds(row.end) ? seconds(row.until!) :
        end === shift[1] ? seconds(first && rules.mode === 'four' ? rules.noonTo : rules.points[3].to) : end
      windows.push({ span, parent, from, arrivalTo, until, originalNoon, key: [start,end,until].join('/') })
    }
  }
  return windows
}

export function datePunches(windows: DateWindow[], cards: SourcePunch[], rules: Rules, required: Interval[]) {
  const selected: (SourcePunch | null)[] = []
  let previous: SourcePunch | null = null
  for (const window of windows) {
    const [start, end] = window.span
    if (!required.some(([a,b]) => Math.min(end,b) > Math.max(start,a))) {
      selected.push(null, null)
      continue
    }
    const noon = window.parent === 1 && rules.mode === 'four' && start === seconds(rules.points[2].scheduled)
    const earliest: number = previous ? Math.max(window.from, previous.seconds + (noon ? rules.gapMinutes * 60 : 1)) : window.from
    const arrival = cards.find(p => p.seconds >= earliest && p.seconds < end && Math.floor(p.seconds/60) <= Math.floor(window.arrivalTo/60)) ?? null
    const onTime = cards.filter(p => p.seconds >= end && Math.floor(p.seconds/60) <= Math.floor(window.until/60))
    const early = arrival ? cards.filter(p => p.seconds > arrival.seconds && p.seconds >= start && p.seconds < end) : []
    const departure = (window.originalNoon ? onTime[0] : onTime.at(-1)) ?? (early.length === 1 ? early[0] : null)
    selected.push(arrival, departure)
    previous = departure
  }
  return selected
}
