export const moduleNames = { attendance: '考勤', cleaning: '数据清洗', statistics: '数据统计' } as const
export type PaidModule = keyof typeof moduleNames
export const products = {
  'attendance-month': { name: '考勤月卡', cents: 1990, days: 30, scope: 'attendance' },
  'cleaning-month': { name: '数据清洗月卡', cents: 1990, days: 30, scope: 'cleaning' },
  'statistics-month': { name: '数据统计月卡', cents: 1990, days: 30, scope: 'statistics' },
  month: { name: '全模块月卡', cents: 4900, days: 30, scope: 'all' },
  quarter: { name: '全模块季卡', cents: 9900, days: 90, scope: 'all' },
} as const
export type ProductId = keyof typeof products
export type Balance = {
  memberUntil: number
  moduleUntil: Record<PaidModule, number>
  trial: Record<PaidModule, number>
  packs: Record<PaidModule, number>
}
export type Source = 'member' | 'trial' | 'pack'
/** 金额以分保存，显示时统一转换成人民币元。 */
export function yuan(cents: number) { return String(cents / 100) }
