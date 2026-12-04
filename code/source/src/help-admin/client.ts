import cloudbase from '@cloudbase/js-sdk'
import { guides, type Guide } from './guides'
import { imageIds, validateHelp, HELP_LIMITS, type PublishedHelp } from './model'
const env = String(import.meta.env.VITE_HELP_ENV_ID ?? '')
const functionName = String(import.meta.env.VITE_HELP_FUNCTION ?? 'jx-help-content')
// A loopback-only development adapter enables repeatable tests without cloud credentials.
export const developmentApi = import.meta.env.DEV && import.meta.env.VITE_HELP_DEV_API === 'http://127.0.0.1:5181' ? 'http://127.0.0.1:5181' : ''
export const localHelp = import.meta.env.VITE_HELP_LOCAL === '1' && location.protocol === 'http:' && location.hostname === '127.0.0.1'
export const adminConfigured = (localHelp || !!env || !!developmentApi) && location.protocol !== 'file:'
let app: ReturnType<typeof cloudbase.init> | undefined
/** 按当前环境初始化云开发客户端并复用会话。 */
function sdk() { if (!adminConfigured) throw Error('管理员服务尚未配置'); return app ??= cloudbase.init({ env, region: 'ap-shanghai', persistence: 'session' }) }
let testSession = ''
/** 向回环开发适配器发送测试请求。 */
async function localRequest(action: string, params: Record<string, unknown> = {}) {
  const response = await fetch('/api/guide/editor', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({action, ...params}), signal: AbortSignal.timeout(15000),
  })
  return await response.json() as {ok: boolean; data?: unknown; error?: string}
}
async function testRequest(action: string, params: Record<string, unknown>) {
  const response = await fetch(developmentApi, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${testSession}` }, body: JSON.stringify({ action, ...params }), signal: AbortSignal.timeout(15000) })
  return await response.json() as { ok: boolean; data?: unknown; error?: string }
}
/** 调用帮助管理服务并校验响应结构。 */
export async function adminCall<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  const result: unknown = localHelp ? await localRequest(action, params) : developmentApi ? await testRequest(action, params) : (await sdk().callFunction({ name: functionName, data: { action, ...params } })).result
  if (!result || typeof result !== 'object' || !('ok' in result) || result.ok !== true || !('data' in result)) throw Error(result && typeof result === 'object' && 'error' in result && typeof result.error === 'string' ? result.error : '服务请求失败，请重试')
  return result.data as T
}
/** 使用当前配置的身份提供方登录。 */
export async function login(username: string, password: string) {
  if (localHelp) {
    const result = await localRequest('login', {username, password})
    if (!result.ok) throw Error(result.error || '登录失败')
    return
  }
  if (developmentApi) { const result = await testRequest('login', { username, password }); if (!result.ok || typeof result.data !== 'string') throw Error('测试账号不正确'); testSession = result.data; return }
  const result = await sdk().auth({ persistence: 'session' }).signInWithPassword({ username, password })
  if (result.error) throw Error('登录失败，请核对账号、密码和云开发安全域名')
}
/** 清除本地测试会话或退出云开发登录。 */
export async function logout() { if (localHelp) { await adminCall('logout'); return }; if (developmentApi) { testSession = ''; return }; if (app) await app.auth().signOut() }
/** 判断编辑器是否拥有有效的登录会话。 */
export async function hasSession() { if (!adminConfigured) return false; if (localHelp) return await adminCall<boolean>('session'); if (developmentApi) return !!testSession; const result = await sdk().auth({ persistence: 'session' }).getSession(); return !result.error && !!result.data.session }
/** 读取公开版本并校验文档结构及图片来源。 */
export async function loadPublished(guide: Guide = 'attendance'): Promise<PublishedHelp | null> {
  const url = localHelp ? new URL('/api/guide/public', location.origin).href : String(import.meta.env.VITE_HELP_PUBLIC_URL ?? '')
  if (location.protocol === 'file:' || !url) return null
  const endpoint = new URL(url)
  if (guide !== 'attendance') endpoint.searchParams.set('guide', guide)
  if (!localHelp && endpoint.protocol !== 'https:' && !(import.meta.env.DEV && endpoint.origin === developmentApi)) return null
  const response = await fetch(endpoint, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) })
  if (!response.ok || !response.body) return null
  const reader = response.body.getReader(); let size = 0; const chunks: Uint8Array[] = []
  try { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 1_500_000) throw Error('帮助响应过大'); chunks.push(value) } } finally { await reader.cancel() }
  const bytes = new Uint8Array(size); let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  const value = JSON.parse(new TextDecoder().decode(bytes)) as PublishedHelp & { guide?: Guide }
  if ((value.guide ?? 'attendance') !== guide) return null
  const document = validateHelp(value.document, guides[guide].imageIds)
  if (typeof value.version !== 'string' || !/^[a-f0-9-]{36}$/.test(value.version)) throw Error('帮助版本无效')
  const images: Record<string, string> = {}
  for (const [id, src] of Object.entries(value.images ?? {})) {
    // Signed image URLs must be HTTPS CloudBase/COS endpoints, never arbitrary trackers.
    if (typeof src !== 'string' || !/^asset:[a-f0-9-]{36}$/.test(id)) continue
    if ((localHelp || developmentApi) && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(src)) { images[id] = src; continue }
    const parsed = new URL(src)
    if (parsed.protocol === 'https:' && /\.(?:tcb\.qcloud\.la|tencentcos\.cn|myqcloud\.com)$/.test(parsed.hostname) && !parsed.username && !parsed.password) images[id] = src
  }
  // 兼容旧云函数返回的部分结果，整篇配图齐全才替换当前可读版本。
  for (const id of imageIds(document)) {
    if (!images[id]) throw Error('帮助配图暂不可用')
  }
  return { version: value.version, document, images }
}
/** 校验并准备要上传的帮助截图。 */
export async function prepareImage(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) throw Error('请选择 10 MiB 以内的 PNG、JPEG 或 WebP 图片')
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d'); if (!context) throw Error('浏览器不支持图片处理')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const result = canvas.toDataURL('image/png').split(',')[1]
    if (result.length * 3 / 4 > HELP_LIMITS.imageBytes) throw Error('转换后的图片超过 1 MiB，请适当裁剪或缩小图片')
    return result
  } finally { bitmap.close() }
}
