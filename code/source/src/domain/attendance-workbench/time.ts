export function seconds(value: string): number {
  const m = /^(\d{1,2})[:：](\d{2})(?:[:：](\d{2}))?$/.exec(value.trim())
  if (!m || +m[1] > 23 || +m[2] > 59 || +(m[3] ?? 0) > 59)
    throw Error('请输入有效的时:分或时:分:秒，不支持跨夜。')
  return +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0)
}
export function showTime(s: number): string {
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}
export function monthDates(month: string): string[] {
  if (!/^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])$/.test(month))
    throw Error('请确认考勤年月（1900—2099）。源表仅有日号，不能自动推断年月。')
  const [y, m] = month.split('-').map(Number)
  return Array.from(
    { length: new Date(Date.UTC(y, m, 0)).getUTCDate() },
    (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`
  )
}
export { validDate } from '../dates.ts'

export type Interval = [number, number]
export function union(ranges: Interval[]): Interval[] {
  const out: Interval[] = []
  for (const [a, b] of ranges.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1)
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}
export function length(ranges: Interval[]): number {
  return union(ranges).reduce((n, [a, b]) => n + b - a, 0)
}
export function intersect(a: Interval, b: Interval): Interval {
  return [Math.max(a[0], b[0]), Math.min(a[1], b[1])]
}
export function subtract(base: Interval, cuts: Interval[]): Interval[] {
  let rest: Interval[] = [base]
  for (const [a, b] of union(cuts))
    rest = rest.flatMap(([x, y]) =>
      b <= x || a >= y
        ? [[x, y] as Interval]
        : ([
            [x, Math.min(y, a)],
            [Math.max(x, b), y],
          ].filter(([l, r]) => r > l) as Interval[])
    )
  return rest
}
export function hours(s: number): number {
  return Math.round(s / 36) / 100
}
