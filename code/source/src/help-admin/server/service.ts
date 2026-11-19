import { randomUUID } from 'node:crypto'
import { imageIds, validateHelp, type HelpDocument, type HelpRevision, type HelpState } from '../model.ts'
export type Asset = { id: string; fileId: string; source: string; createdAt: string }
export type Transaction = { state(): Promise<HelpState | null>; putState(state: HelpState): Promise<void>; revision(id: string): Promise<HelpRevision | null>; putRevision(revision: HelpRevision): Promise<void> }
export type HelpStore = {
  transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T>
  state(): Promise<HelpState | null>
  revision(id: string): Promise<HelpRevision | null>
  revisions(): Promise<HelpRevision[]>
  asset(id: string): Promise<Asset | null>
}
export type Actor = { uid: string; anonymous: boolean }
export function requireAdmin(actor: Actor, allowlist: ReadonlySet<string>) {
  if (!actor.uid || actor.anonymous || !allowlist.has(actor.uid)) throw Error('请使用已授权的管理员账号登录')
}
export class HelpService {
  private store: HelpStore
  private builtins: ReadonlySet<string>
  private admins: ReadonlySet<string>
  constructor(store: HelpStore, builtins: ReadonlySet<string>, admins: ReadonlySet<string>) { this.store = store; this.builtins = builtins; this.admins = admins }
  async read(actor: Actor) { requireAdmin(actor, this.admins); return this.store.state() }
  async history(actor: Actor) { requireAdmin(actor, this.admins); return (await this.store.revisions()).map(r => ({ id: r.id, createdAt: r.createdAt, note: r.note })) }
  async version(actor: Actor, id: string) { requireAdmin(actor, this.admins); return this.store.revision(id) }
  async publicVersion() {
    const state = await this.store.state()
    return state?.publishedId ? this.store.revision(state.publishedId) : null
  }
  private async valid(value: unknown): Promise<HelpDocument> {
    const doc = validateHelp(value, this.builtins)
    for (const id of imageIds(doc)) if (!await this.store.asset(id)) throw Error('图片尚未上传或不存在，请重新选择')
    return doc
  }
  async save(actor: Actor, expected: number, value: unknown): Promise<HelpState> {
    requireAdmin(actor, this.admins)
    const draft = await this.valid(value)
    return this.store.transaction(async tx => {
      const state = await tx.state()
      this.checkRevision(state, expected)
      const next = { revision: expected + 1, draft, publishedId: state?.publishedId ?? null }
      await tx.putState(next)
      return next
    })
  }
  async publish(actor: Actor, expected: number, note: string, restoreId?: string): Promise<HelpState> {
    requireAdmin(actor, this.admins)
    if (typeof note !== 'string' || !note.trim() || note.length > 200) throw Error('请填写 1–200 字发布说明')
    return this.store.transaction(async tx => {
      const state = await tx.state()
      this.checkRevision(state, expected)
      if (!state) throw Error('请先保存草稿')
      const restored = restoreId ? await tx.revision(restoreId) : null
      if (restoreId && !restored) throw Error('回退版本不存在')
      const document = validateHelp(restored?.document ?? state.draft, this.builtins)
      const revision = { id: randomUUID(), createdAt: new Date().toISOString(), note: restoreId ? `回退至 ${restoreId}：${note}` : note, document }
      const next = { revision: expected + 1, draft: document, publishedId: revision.id }
      // Immutable history and published pointer commit together. A failed write leaves both unchanged.
      await tx.putRevision(revision)
      await tx.putState(next)
      return next
    })
  }
  private checkRevision(state: HelpState | null, expected: number) {
    if (!Number.isSafeInteger(expected) || expected < 0 || expected !== (state?.revision ?? 0)) throw Error('内容已被其他页面修改，请导出当前草稿后重新载入')
  }
}
