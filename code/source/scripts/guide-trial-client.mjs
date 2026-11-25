// 仅在离线验收构建中替换传输层，正式网站继续使用 CloudBase。
import { fixtures } from './help-fixture.mjs'
export { prepareImage } from '../src/help-admin/client.ts'
import { embeddedGuide } from '../src/help-admin/embedded-guides.ts'
for (const guide of ['attendance', 'cleaning']) fixtures[guide].seed(embeddedGuide(guide))
export const developmentApi = 'offline'
export const adminConfigured = true
let signed = true
const actor = { uid: 'test-editor', anonymous: false }
/** 读取临时验收会话状态。 */
export async function hasSession() { return signed }
/** 结束当前离线验收会话。 */
export async function logout() { signed = false }
/** 验证本机演示凭据后打开验收后台。 */
export async function login(username, password) {
  if (username !== 'test-editor' || password !== 'local-test-only') throw Error('重新打开离线验收文件即可进入')
  signed = true
}
/** 只在当前打开的验收页内模拟传输，保存与发布沿用正式版服务逻辑。 */
export async function adminCall(action, params = {}) {
  if (!signed) throw Error('请重新打开离线验收文件')
  const cleaning = action.startsWith('cleaning:')
  const { service, images, assets } = fixtures[cleaning ? 'cleaning' : 'attendance']
  switch (cleaning ? action.slice(9) : action) {
    case 'read': {
      const { state, published } = await service.readerState(actor)
      return { state, published, images: { ...(published && images(published)), ...(state && images(state.draft)) } }
    }
    case 'save': return service.save(actor, params.revision, params.document)
    case 'publish': return service.publish(actor, params.revision, params.note)
    case 'rollback': return service.publish(actor, params.revision, params.note, params.version)
    case 'history': return service.history(actor)
    case 'upload': {
      const id = 'asset:' + globalThis.crypto.randomUUID(), url = 'data:image/png;base64,' + params.base64
      assets.set(id, { id, fileId: id, url })
      return { id, url }
    }
    default: throw Error('未知操作')
  }
}
/** 读取对应模块在本机发布的指南。 */
export async function loadPublished(guide) {
  const { service, images } = fixtures[guide]
  const version = await service.publicVersion()
  return version && { version: version.id, document: version.document, images: images(version.document) }
}
