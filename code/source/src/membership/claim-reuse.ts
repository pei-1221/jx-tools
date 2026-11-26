import { request } from '../account/client'
import { currentSpace, sameSpace, type ProjectSpace } from '../domain/local-project'
import type { PaidModule, Source } from '../../server/user-account/member-catalog'

export type ClaimReceipt = { settled: boolean; source: Source }
/** 领取时使用原有批次指纹和后台幂等结算；生成失败或切换账号时取消预占。 */
export async function claimReuse<T>(module: PaidModule, batch: string, related: string, bytes: Uint8Array | undefined, space: ProjectSpace, active: () => boolean, prepare: () => Promise<T>) {
  async function verify() {
    if (!space.owner || !active() || !sameSpace(space, await currentSpace())) throw Error('请在当前账号中重新打开任务。')
  }
  const owner = space.owner
  if (!owner) throw Error('请登录后领取。')
  await verify()
  if (!bytes?.byteLength) throw Error('未找到原始文件，请重新导入后领取。')
  const fingerprint = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes))
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([space.owner, module, batch, related, ...new Uint8Array(fingerprint)])))
  const task = { module, owner, task: Array.from(new Uint8Array(hash), v => v.toString(16).padStart(2, '0')).join('') }
  const start = await request<ClaimReceipt>('member-start', task)
  const pulse = window.setInterval(() => {
    void request('member-renew', task).catch(() => undefined)
  }, 30_000)
  try {
    const value = await prepare()
    await verify()
    const result = await request<ClaimReceipt>('member-claim', task)
    await verify()
    return { value, result, alreadySettled: start.settled }
  } catch (e) {
    await request('member-cancel', task).catch(() => undefined)
    throw e
  }
  finally {
    window.clearInterval(pulse)
  }
}
