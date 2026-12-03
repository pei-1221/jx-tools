import type { RecordStore } from '../record-store.ts'
import { AccountError } from './service.ts'
import { products, type Balance, type PaidModule, type ProductId, type Source } from './member-catalog.ts'

type Hold = { module: PaidModule; task: string; source: Source; until: number; lease: number }
type Wallet = Balance & { hold?: Hold }
type StoredWallet = Omit<Wallet, 'moduleUntil'> & { moduleUntil?: Partial<Balance['moduleUntil']> }
type Paid = { owner: string; product: ProductId | `${PaidModule}-pack`; cents: number }
const day = 86_400_000

/** 旧钱包沿用原到期时刻、试用和次包余额，未开通过的单模块期限为零。 */
async function wallet(store: RecordStore, owner: string): Promise<Wallet> {
  const account = await store.get<StoredWallet>('member-wallet', owner) ??
    { memberUntil: 0, trial: { attendance: 1, cleaning: 1 }, packs: { attendance: 0, cleaning: 0 } }
  return { ...account, moduleUntil: { attendance: 0, cleaning: 0, ...account.moduleUntil } }
}
/** 仅供后续已验签、已核单的服务端支付适配器调用。订单与发放在同一事务提交。 */
export function grantPaidOrder(store: RecordStore, order: string, paid: Paid, now: number) {
  if (!order || !paid.owner) throw Error('支付订单与商品不匹配。')
  return store.transaction(async () => {
    const previous = await store.get<Paid>('member-grant', order)
    if (previous) {
      if (previous.owner !== paid.owner || previous.product !== paid.product || previous.cents !== paid.cents) throw Error('订单发放信息冲突。')
      return
    }
    if (paid.product === 'attendance-pack' || paid.product === 'cleaning-pack')
      throw Error('该次包已停售，无法发放新订单。')
    if (!Object.hasOwn(products, paid.product) || products[paid.product].cents !== paid.cents)
      throw Error('支付订单与商品不匹配。')
    const account = await wallet(store, paid.owner)
    const { scope, days } = products[paid.product]
    if (scope === 'all') account.memberUntil = Math.max(now, account.memberUntil) + days * day
    else account.moduleUntil[scope] = Math.max(now, account.moduleUntil[scope]) + days * day
    await store.put('member-wallet', paid.owner, account)
    await store.put('member-grant', order, paid)
  })
}
/** 限免期兼容旧客户端。上层已核验账号，任务应答无需读取或写入钱包。 */
export function freeReuseReceipt(action: string, module: unknown, task: unknown) {
  if ((module !== 'attendance' && module !== 'cleaning') || typeof task !== 'string' || !/^[a-f0-9]{64}$/.test(task))
    throw new AccountError(400, '任务或模块无效。')
  if (!['member-start','member-renew','member-claim','member-cancel'].includes(action))
    throw new AccountError(400, '任务操作无效。')
  return { settled: action !== 'member-cancel', source: 'free' as const }
}
/** 已登录的账号事务中处理预占、结算和释放，重复领取只读首次回执。 */
export async function memberAction(store: RecordStore, owner: string, now: number, action: string, module?: unknown, task?: unknown) {
  const account = await wallet(store, owner)
  if (action === 'membership') return {
    memberUntil: account.memberUntil, moduleUntil: account.moduleUntil, trial: account.trial, packs: account.packs,
  }
  if ((module !== 'attendance' && module !== 'cleaning') || typeof task !== 'string' || !/^[a-f0-9]{64}$/.test(task))
    throw new AccountError(400, '任务或模块无效。')
  const receiptKey = [owner, module, task].join('.')
  const settled = await store.get<{source: Source}>('member-receipt', receiptKey)
  if (settled) return { settled: true, source: settled.source }
  const hold = account.hold, active = hold && hold.until > now
  const same = active && hold.task === task && hold.module === module
  const hasMember = Math.max(account.memberUntil, account.moduleUntil[module]) > now
  if (action === 'member-start') {
    if (active && !same && hold.lease > now) throw new AccountError(409, '请先完成当前付费任务，或在原任务中取消。')
    const source = hasMember ? 'member' : account.trial[module] > 0 ? 'trial' : account.packs[module] > 0 ? 'pack' : null
    if (!source) throw new AccountError(402, '本模块试用已用完，请先开通本模块或全模块会员。')
    account.hold = { module, task, source, until: same ? hold.until : now + day, lease: now + 300_000 }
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
  if (hold.source === 'member' && !hasMember) throw new AccountError(409, '会员已到期，本次未扣次，请重新领取。')
  const source = hasMember ? 'member' : hold.source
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
