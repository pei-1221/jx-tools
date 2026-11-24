import { createHash } from 'node:crypto'
import { usage } from '../../server/usage-event.ts'

export type Stage = 'visit' | 'import' | 'export'
type Counts = Record<Stage, number>
export type Report = { from: string; to: string; totals: Counts; days: (Counts & { date: string })[] }
export type Mark = { _id: string; device: string; stage: Stage }
export type UsageDB = {
  save(id: string, device: string, stage: Stage): Promise<void>
  page(after: string, until: string): Promise<Mark[]>
}
const dayMs = 86400000
/** 将服务端时间换算为北京时间日期。 */
function day(time: number) { return new Date(time + 8 * 3600000).toISOString().slice(0, 10) }
/** 给日表和周期合计分别创建去重集合。 */
function buckets() { return { visit: new Set<string>(), import: new Set<string>(), export: new Set<string>() } }
/** 输出数量，避免将设备标识返回给管理页面。 */
function counts(b: ReturnType<typeof buckets>): Counts { return { visit: b.visit.size, import: b.import.size, export: b.export.size } }
/** 在指定日期范围按主键游标分页，日内与整个周期分别去重。 */
export async function report(db: UsageDB, days: 1 | 7, now: number): Promise<Report> {
  const dates = Array.from({ length: days }, /* 按统计时段列出北京时间的日期。 */ (_, i) => day(now - i * dayMs))
  const daily = new Map(dates.map(/* 为每一天建立独立的去重集合。 */ date => [date, buckets()]))
  const total = buckets()
  const from = dates[days - 1], to = dates[0]
  let after = from + ':'
  for (;;) {
    const rows = await db.page(after, day(now + dayMs) + ':')
    for (const row of rows) {
      const b = daily.get(row._id.slice(0, 10))
      if (!b || !Object.hasOwn(b, row.stage) || !row.device || row._id <= after) throw Error('统计记录无效')
      after = row._id
      b[row.stage].add(row.device)
      total[row.stage].add(row.device)
    }
    if (rows.length < 100) break
  }
  return { from, to, totals: counts(total), days: dates.map(/* 输出每日去重后的计数。 */ date => ({ date, ...counts(daily.get(date)!) })) }
}
/** 按批准的首发事件协议接收数据，仅成功的三个步骤持久化。 */
export async function collect(db: UsageDB, body: Record<string, unknown>, now: number) {
  const e = usage(body)
  if (e.module !== 'attendance' || e.source !== 'web' || e.outcome !== 'success' ||
    (e.stage !== 'visit' && e.stage !== 'import' && e.stage !== 'export')) return false
  const device = createHash('sha256').update('jx-attendance-v1:' + e.device).digest('hex').slice(0, 32)
  await db.save(day(now) + ':' + device + ':' + e.stage, device, e.stage)
  return true
}
