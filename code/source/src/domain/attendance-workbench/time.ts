/** 将当日打卡文本解析为秒，接受半角或全角冒号，拒绝无效或跨夜时刻。 */
export function seconds(value: string): number {
  const m = /^(\d{1,2})[:：](\d{2})(?:[:：](\d{2}))?$/.exec(value.trim())
  if (!m || +m[1] > 23 || +m[2] > 59 || +(m[3] ?? 0) > 59)
    throw Error('请输入有效的时:分或时:分:秒，不支持跨夜。')
  return +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0)
}
/** 将当日秒数显示为固定宽度的时分秒，方便核对源卡。 */
export function showTime(s: number): string {
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map(/* 时、分、秒各保留两位，避免导出和界面显示不同。 */ (n) => String(n).padStart(2, '0'))
    .join(':')
}
/** 仅接受明确的有效考勤年月，按该月实际天数生成逐日日期。 */
export function monthDates(month: string): string[] {
  if (!/^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])$/.test(month))
    throw Error('请确认考勤年月（1900—2099）。源表仅有日号，不能自动推断年月。')
  const [y, m] = month.split('-').map(Number)
  return Array.from(
    { length: new Date(Date.UTC(y, m, 0)).getUTCDate() },
    /** 把从零开始的位置转换成两位日号，确保日期字符串可排序。 */
    (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`
  )
}
export { validDate } from '../dates.ts'

export type Interval = [number, number]
/** 合并重叠或相邻的有效区间，供工时去重及休假扣减共用。 */
export function union(ranges: Interval[]): Interval[] {
  const out: Interval[] = []
  for (const [a, b] of ranges.filter(/* 反向和零时长区间对工时没有贡献。 */ ([a, b]) => b > a).sort(/* 先按开始时间排列，使相邻区间可一次合并。 */ (x, y) => x[0] - y[0])) {
    const last = out.at(-1)
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}
/** 先合并交叉区间再累计秒数，同一时段只记一次。 */
export function length(ranges: Interval[]): number {
  return union(ranges).reduce(/* 在已经去重的区间上累积实际秒数。 */ (n, [a, b]) => n + b - a, 0)
}
/** 求两区间重合边界，交集为空时由后续时长计算剔除。 */
export function intersect(a: Interval, b: Interval): Interval {
  return [Math.max(a[0], b[0]), Math.min(a[1], b[1])]
}
/** 从基础时段扣除多个休息或休假区间，返回仍应计时的片段。 */
export function subtract(base: Interval, cuts: Interval[]): Interval[] {
  let rest: Interval[] = [base]
  for (const [a, b] of union(cuts))
    rest = rest.flatMap(/* 把每个剩余片段在当前扣减区间的两端切开。 */ ([x, y]) =>
      b <= x || a >= y
        ? [[x, y] as Interval]
        : ([
            [x, Math.min(y, a)],
            [Math.max(x, b), y],
          ].filter(/* 只保留仍有实际时长的两侧片段。 */ ([l, r]) => r > l) as Interval[])
    )
  return rest
}
/** 以秒为输入，换算成保留两位小数的小时数。 */
export function hours(s: number): number {
  return Math.round(s / 36) / 100
}
