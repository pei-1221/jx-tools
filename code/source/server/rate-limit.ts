import { createHash } from 'node:crypto'
import type { RecordStore } from './record-store.ts'

/** Shared fixed windows survive restarts; no IP or account name stored in clear text. */
/** 按输入摘要和时间窗计数，并返回此次请求是否超过限额。 */
export async function limited(store: RecordStore, input: string, maximum: number, now = Date.now()) {
  const id = createHash('sha256').update(input).digest('hex')
  return store.transaction(/* 事务内重读计数器，窗口到期则重置，再累计本次请求。 */ async () => {
    const previous = await store.get<{ n: number; until: number }>('rate-limit', id)
    const item = previous && previous.until > now ? previous : { n: 0, until: now + 60000 }
    if (item.n >= maximum) return true
    item.n++
    await store.put('rate-limit', id, item)
    return false
  })
}
