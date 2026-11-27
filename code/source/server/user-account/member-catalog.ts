export const moduleNames = { attendance: '考勤', cleaning: '数据清洗' } as const
export type PaidModule = keyof typeof moduleNames
export const products = {
  'attendance-pack': { name: '考勤次包', cents: 1990, count: 3, module: 'attendance' },
  'cleaning-pack': { name: '数据清洗次包', cents: 1990, count: 3, module: 'cleaning' },
  month: { name: '全模块月卡', cents: 4900, months: 1 },
  quarter: { name: '全模块季卡', cents: 9900, months: 3 },
} as const
export type ProductId = keyof typeof products
export type Balance = { memberUntil: number; trial: Record<PaidModule, number>; packs: Record<PaidModule, number> }
export type Source = 'member' | 'trial' | 'pack'
/** 金额以分保存，显示时统一转换成人民币元。 */
export function yuan(cents: number) { return String(cents / 100) }
