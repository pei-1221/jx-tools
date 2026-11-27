import type { RecordStore } from '../record-store.ts'
import { AccountError } from './service.ts'
import { products, type Balance, type PaidModule, type ProductId, type Source } from './member-catalog.ts'

type Hold = { module: PaidModule; task: string; source: Source; until: number; lease: number }
type Wallet = Balance & { hold?: Hold }
type Paid = { owner: string; product: ProductId; cents: number }
const day = 86_400_000

/** 老账号也按各模块一次初始化，数据库只保存账号代号及权益。 */
async function wallet(store: RecordStore, owner: string): Promise<Wallet> {
  return await store.get<Wallet>('member-wallet', owner) ??
    { memberUntil: 0, trial: { attendance: 1, cleaning: 1 }, packs: { attendance: 0, cleaning: 0 } }
}
/** 按北京时间的自然月顺延，到期月份没有同一天时取月末。 */
function extend(start: number, months: number) {
  const offset = 8 * 3_600_000
  const shifted = new Date(start + offset), date = shifted.getUTCDate()
  shifted.setUTCDate(1)
  shifted.setUTCMonth(shifted.getUTCMonth() + months + 1, 0)
  shifted.setUTCDate(Math.min(date, shifted.getUTCDate()))
  return shifted.getTime() - offset
}
/** 仅供后续已验签、已核单的服务端支付适配器调用。订单与发放在同一事务提交。 */
export function grantPaidOrder(store: RecordStore, order: string, paid: Paid, now: number) {
  if (!order || !paid.owner || !Object.hasOwn(products, paid.product) || products[paid.product].cents !== paid.cents)
    throw Error('支付订单与商品不匹配。')
  return store.transaction(async () => {
    const previous = await store.get<Paid>('member-grant', order)
    if (previous) {
      if (previous.owner !== paid.owner || previous.product !== paid.product || previous.cents !== paid.cents) throw Error('订单发放信息冲突。')
      return
    }
    const account = await wallet(store, paid.owner), product = products[paid.product]
    if ('count' in product) account.packs[product.module] += product.count
    else account.memberUntil = extend(Math.max(now, account.memberUntil), product.months)
    await store.put('member-wallet', paid.owner, account)
    await store.put('member-grant', order, paid)
  })
}
/** 已登录的账号事务中处理预占、结算和释放，重复领取只读首次回执。 */
export async function memberAction(store: RecordStore, owner: string, now: number, action: string, module?: unknown, task?: unknown) {
  const account = await wallet(store, owner)
  if (action === 'membership') return { memberUntil: account.memberUntil, trial: account.trial, packs: account.packs }
  if ((module !== 'attendance' && module !== 'cleaning') || typeof task !== 'string' || !/^[a-f0-9]{64}$/.test(task))
    throw new AccountError(400, '任务或模块无效。')
  const receiptKey = [owner, module, task].join('.')
  const settled = await store.get<{source: Source}>('member-receipt', receiptKey)
  if (settled) return { settled: true, source: settled.source }
  const hold = account.hold, active = hold && hold.until > now
  const same = active && hold.task === task && hold.module === module
  if (action === 'member-start') {
    if (same) {
      account.hold = {...hold,lease:now + 300_000}
      await store.put('member-wallet', owner, account)
      return { settled: false, source: hold.source }
    }
    if (active && hold.lease > now) throw new AccountError(409, '请先完成当前付费任务，或在原任务中取消。')
    const source = account.memberUntil > now ? 'member' : account.trial[module] > 0 ? 'trial' : account.packs[module] > 0 ? 'pack' : null
    if (!source) throw new AccountError(402, '本模块试用已用完，请先购买次包或会员。')
    account.hold = { module, task, source, until: now + day, lease: now + 300_000 }
    await store.put('member-wallet', owner, account)
    return { settled: false, source }
  }
  if (action === 'member-renew') {
    if (!same) throw new AccountError(409, '请重新开始当前任务。')
    account.hold = {...hold,lease:now + 300_000}
    await store.put('member-wallet', owner, account)
    return { settled: false, source: hold.source }
  }
  if (action === 'member-cancel') {
    if (same) { delete account.hold; await store.put('member-wallet', owner, account) }
    return { settled: false }
  }
  if (action !== 'member-claim' || !same) throw new AccountError(409, '任务预占已失效，请重新领取。')
  const source = account.memberUntil > now ? 'member' : hold.source
  if (source !== 'member') {
    const balance = source === 'pack' ? account.packs : account.trial
    if (balance[module] < 1) throw new AccountError(409, '权益余额已变化，请重新核对。')
    balance[module]--
  }
  delete account.hold
  await store.put('member-wallet', owner, account)
  await store.put('member-receipt', receiptKey, { source, at: now })
  return { settled: true, source }
}
