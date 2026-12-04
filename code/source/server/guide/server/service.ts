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
/** 要求非匿名的云端用户编号命中管理员白名单。 */
export function requireAdmin(actor: Actor, allowlist: ReadonlySet<string>) {
  if (!actor.uid || actor.anonymous || !allowlist.has(actor.uid)) throw Error('请使用已授权的管理员账号登录')
}
export class HelpService {
  private store: HelpStore
  private builtins: ReadonlySet<string>
  private admins: ReadonlySet<string>
  /** 保存帮助存储适配器、内置图片和管理员名单，供各操作共用。 */
  constructor(store: HelpStore, builtins: ReadonlySet<string>, admins: ReadonlySet<string>) { this.store = store; this.builtins = builtins; this.admins = admins }
  /** 验证编辑权限后返回草稿状态。 */
  async read(actor: Actor) { requireAdmin(actor, this.admins); return this.store.state() }
  /** 按同一次读取的发布指针取正文，并保留独立的未发布草稿。 */
  async readerState(actor: Actor) {
    const state = await this.read(actor)
    if (!state?.publishedId) return { state, published: null }
    const version = await this.store.revision(state.publishedId)
    if (!version) throw Error('帮助发布版本缺失，请核对发布历史')
    const published = JSON.stringify(version.document) === JSON.stringify(state.draft) ? null : version.document
    return { state, published }
  }
  /** 验证编辑权限后返回发布历史的基本信息。 */
  async history(actor: Actor) { requireAdmin(actor, this.admins); return (await this.store.revisions()).map(/* 投影版本号、时间和说明，避免列表携带整篇正文。 */ r => ({ id: r.id, createdAt: r.createdAt, note: r.note })) }
  /** 验证管理员身份后按编号读取指定帮助版本。 */
  async version(actor: Actor, id: string) { requireAdmin(actor, this.admins); return this.store.revision(id) }
  /** 跟随已发布版本指针读取对外正文，尚未发布时返回空值。 */
  async publicVersion() {
    const state = await this.store.state()
    return state?.publishedId ? this.store.revision(state.publishedId) : null
  }
  /** 校验帮助正文结构，并确认所有上传图片在存储中存在。 */
  private async valid(value: unknown): Promise<HelpDocument> {
    const doc = validateHelp(value, this.builtins)
    for (const id of imageIds(doc)) if (!await this.store.asset(id)) throw Error('图片尚未上传或不存在，请重新选择')
    return doc
  }
  /** 验证管理员、正文和素材后按客户端修订号提交草稿。 */
  async save(actor: Actor, expected: number, value: unknown): Promise<HelpState> {
    requireAdmin(actor, this.admins)
    const draft = await this.valid(value)
    return this.store.transaction(/* 事务内核对修订号并更新草稿，保留原有公开版本指针。 */ async tx => {
      const state = await tx.state()
      this.checkRevision(state, expected)
      const next = { revision: expected + 1, draft, publishedId: state?.publishedId ?? null }
      await tx.putState(next)
      return next
    })
  }
  /** 按指定修订发布草稿，回退时读取指定历史正文并另建版本。 */
  async publish(actor: Actor, expected: number, note: string, restoreId?: string): Promise<HelpState> {
    requireAdmin(actor, this.admins)
    if (typeof note !== 'string' || !note.trim() || note.length > 200) throw Error('请填写 1–200 字发布说明')
    return this.store.transaction(/* 在一个事务中校验来源、写入版本快照并切换公开指针。 */ async tx => {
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
  /** 对比期望修订与当前值，过期或无效时阻止覆盖。 */
  private checkRevision(state: HelpState | null, expected: number) {
    if (!Number.isSafeInteger(expected) || expected < 0 || expected !== (state?.revision ?? 0)) throw Error('内容已被其他页面修改，请导出当前草稿后重新载入')
  }
}
