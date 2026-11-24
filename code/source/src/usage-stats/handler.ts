import { Buffer } from 'node:buffer'
import { collect, report, type UsageDB } from './service.ts'

type Identity = { uid?: string; isAnonymous?: boolean }
/** 网关只接收公开配置和匿名上报，报表只允许平台认证的白名单账号读取。 */
export async function handle(event: Record<string, unknown>, db: UsageDB, identity: () => Identity, allowed: ReadonlySet<string>, origin: string, enabled: boolean) {
  if (typeof event.httpMethod !== 'string') {
    const actor = identity()
    if (!actor.uid || actor.isAnonymous || !allowed.has(actor.uid)) return { ok: false, error: '请使用已授权的管理员账号登录' }
    if (event.action !== 'report' || (event.days !== 1 && event.days !== 7)) return { ok: false, error: '查询条件无效' }
    try { return { ok: true, data: await report(db, event.days, Date.now()) } }
    catch { return { ok: false, error: '未能读取统计，请检查集合权限或重试' } }
  }
  /** 构造无缓存 HTTP 响应；报表不经过公开网关。 */
  const respond = (statusCode: number, data: object) => ({ statusCode, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, body: JSON.stringify(data) })
  if (event.httpMethod === 'GET') return respond(200, { online: enabled })
  if (event.httpMethod !== 'POST') return respond(405, { error: '方法不支持' })
  const headers = Object.fromEntries(Object.entries(event.headers ?? {}).map(/* 统一请求头名称以便后续查找。 */ ([k,v]) => [k.toLowerCase(), v]))
  if (headers.origin !== origin || !/^application\/json(?:\s*;|$)/i.test(String(headers['content-type']))) return respond(403, { error: '来源或格式无效' })
  if (!enabled) return respond(200, { accepted: false })
  if (typeof event.body !== 'string' || event.body.length > 4096) return respond(400, { error: '请求无效' })
  let body: Record<string, unknown>
  try {
    body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body)
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error()
  } catch { return respond(400, { error: '请求无效' }) }
  try { return respond(200, { accepted: await collect(db, body, Date.now()) }) }
  catch (error) {
    if (error instanceof Error && ['统计字段无效','不允许的统计字段','标识无效','事件无效','事件字段无效'].includes(error.message)) return respond(400, { error: '统计字段无效' })
    return respond(503, { error: '记录暂不可用' })
  }
}
