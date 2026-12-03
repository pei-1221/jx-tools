import cloudbase from '@cloudbase/node-sdk'
import process from 'node:process'
import { randomUUID } from 'node:crypto'
import { statisticsImageIds } from '../../statistics-guide/content.ts'
import { cleaningImageIds } from '../../cleaning/guide-document.ts'
import { helpArticles } from '../../attendance/help-content.ts'
import { imageIds, type HelpState, type HelpRevision, type HelpDocument } from '../model.ts'
import { HelpService, requireAdmin, type Asset, type HelpStore, type Transaction } from './service.ts'
import { validatePng } from './png.ts'
import { readDocument as read } from './database-response.ts'
// v4 requires an explicit string environment ID; its legacy .d.ts still exposes symbols.
const environmentId = process.env.HELP_ENV_ID
if (!environmentId) throw Error('HELP_ENV_ID must be configured on the cloud function')
const app = cloudbase.init({ env: environmentId })
const db = app.database()
const collection = 'jx_help_cms'
const admins = new Set((process.env.HELP_ADMIN_UIDS ?? '').split(',').map(/* 清理管理员白名单中每个用户编号两端的空白。 */ x => x.trim()).filter(Boolean))
const builtins = new Set(helpArticles.flatMap(/* 取得每篇内置文章各步骤引用的图片标识。 */ a => a.steps.map(/* 从单步内容提取用于校验的图片编号。 */ s => s.shot)))
/** 考勤沿用原记录键，清洗使用独立的草稿、版本与图片。 */
function moduleStore(prefix: string, imageIds: Set<string>) {
  const store: HelpStore = {
    state: /* 读取帮助编辑器的当前草稿状态。 */ () => read<HelpState>(db.collection(collection).doc(prefix + 'state')),
    revision: /* 按发布版本编号读取历史快照。 */ id => read<HelpRevision>(db.collection(collection).doc(`${prefix}version-${id}`)),
    asset: /* 将素材编号映射到云数据库中的图片记录。 */ id => read<Asset>(db.collection(collection).doc(prefix + id.replace(':', '-'))),
    revisions: /* 按发布时间倒序读取最近一百个版本。 */ async () => (await db.collection(collection).where({ kind: prefix + 'version' }).orderBy('createdAt', 'desc').limit(100).get()).data as HelpRevision[],
    transaction: /* 开启云事务，正文状态和快照写入成功后统一提交，异常时回滚。 */ async <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => {
      const tx = await db.startTransaction()
      try {
        const c = tx.collection(collection)
        const result = await work({ state: /* 在事务快照内读取草稿及其版本号。 */ () => read<HelpState>(c.doc(prefix + 'state'), true), revision: /* 在同一事务读取指定历史版本，供回退操作使用。 */ id => read<HelpRevision>(c.doc(`${prefix}version-${id}`), true),
          putState: /* 在事务内保存最新草稿状态并标记记录类型。 */ async state => { await c.doc(prefix + 'state').set({ ...state, kind: prefix + 'state' }) },
          putRevision: /* 在事务内保存带类型标识的历史版本快照。 */ async rev => { await c.doc(`${prefix}version-${rev.id}`).set({ ...rev, kind: prefix + 'version' }) } })
        await tx.commit(); return result
      } catch (error) { await tx.rollback('help operation failed'); throw error }
    },
  }
  return { store, service: new HelpService(store, imageIds, admins), prefix }
}
const guides = { attendance: moduleStore('', builtins), cleaning: moduleStore('cleaning-', cleaningImageIds), statistics:moduleStore('statistics-',statisticsImageIds), statisticsTour:moduleStore('statisticsTour-',statisticsImageIds) }
/** 仅记录操作名和筛选后的错误代码，保护身份与数据库细节。 */
function logFailure(operation: string, error: unknown) {
  const candidate = error && typeof error === 'object' && 'code' in error ? error.code : undefined
  const code = typeof candidate === 'string' && /^[A-Z][A-Z0-9_.-]{0,79}$/.test(candidate) ? candidate : 'UNCLASSIFIED'
  // Record only a bounded SDK code, never messages, payloads, credentials or stacks.
  console.error(JSON.stringify({ event: 'help-service-failure', operation, code,
    shapeMismatch: error instanceof Error && error.message === 'Database response invalid' }))
}
/** 按文档实际引用分批获取图片限时地址，素材缺失时中止。 */
async function images(store: HelpStore, document: HelpDocument, requireAll = false) {
  const ids = imageIds(document), output: Record<string, string> = {}
  // Batch URL requests; never return private draft assets through the public route.
  for (let offset = 0; offset < ids.length; offset += 50) {
    const assets = await Promise.all(ids.slice(offset, offset + 50).map(/* 读取一项正文所引用的素材元数据。 */ id => store.asset(id)))
    if (assets.some(/* 检查本批次是否存在缺失的素材记录。 */ a => !a)) throw Error('图片缺失')
    const valid = assets.filter(/* 保留已读取的素材并将类型收窄为有效记录。 */ (a): a is Asset => !!a)
    const result = await app.getTempFileURL({ fileList: valid.map(/* 将云文件编号映射为一小时有效的取址请求。 */ a => ({ fileID: a.fileId, maxAge: 3600 })) })
    for (const a of valid) {
      const url = result.fileList.find(/* 按文件编号匹配本次返回的图片地址。 */ f => f.fileID === a.fileId)?.tempFileURL
      if (url && url.startsWith('https://')) output[a.id] = url
      // 公开正文须与配图一起可用；草稿仍可打开以便管理员更换损坏的图片。
      else if (requireAll) throw Error('帮助配图暂不可用')
    }
  }
  return output
}
/** SDK identity is read exclusively from the trusted CloudBase invocation context. */
/** HTTP 仅公开读取已发布版本；编辑动作要求云端身份属于管理员白名单。 */
export async function main(event: Record<string, unknown>) {
  const http = typeof event.httpMethod === 'string'
  if (http) {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': process.env.HELP_PUBLIC_ORIGIN ?? 'https://jianxutools.cn', 'X-Content-Type-Options': 'nosniff' }
    if (event.httpMethod !== 'GET') return { statusCode: 405, headers, body: JSON.stringify({ error: '只允许读取已发布帮助' }) }
    try {
      const params = event.queryStringParameters ?? event.queryString ?? event.rawQueryString
      const guide = typeof params === 'string' ? new URLSearchParams(params).get('guide') : params && typeof params === 'object' && 'guide' in params ? params.guide : undefined
      if (guide && guide !== 'attendance' && guide !== 'cleaning' && guide !== 'statistics' && guide !== 'statisticsTour') return { statusCode: 404, headers, body: '{}' }
      const module = guide === 'cleaning' || guide === 'statistics' || guide === 'statisticsTour' ? guide : 'attendance'
      const { service, store } = guides[module]
      const version = await service.publicVersion()
      return { statusCode: version ? 200 : 404, headers, body: JSON.stringify(version ? { guide: module, version: version.id, document: version.document, images: await images(store, version.document, true) } : { error: '尚未发布' }) }
    } catch (error) { logFailure('public-read', error); return { statusCode: 503, headers, body: JSON.stringify({ error: '帮助服务暂不可用' }) } }
  }
  try {
    const identity = app.auth().getUserInfo()
    const actor = { uid: identity.uid, anonymous: identity.isAnonymous }
    requireAdmin(actor, admins)
    const action = String(event.action)
    const module = (['cleaning','statistics','statisticsTour'] as const).find(id => action.startsWith(id + ':'))
    const { service, store, prefix } = guides[module ?? 'attendance']
    switch (module ? action.slice(module.length+1) : action) {
      case 'read': {
        const { state, published } = await service.readerState(actor)
        const [draftImages, publishedImages] = await Promise.all([
          state ? images(store, state.draft) : {}, published ? images(store, published, true) : {},
        ])
        return { ok: true, data: { state, published, images: { ...publishedImages, ...draftImages } } }
      }
      case 'save': return { ok: true, data: await service.save(actor, typeof event.revision === 'number' ? event.revision : NaN, event.document) }
      case 'publish': return { ok: true, data: await service.publish(actor, typeof event.revision === 'number' ? event.revision : NaN, String(event.note ?? '')) }
      case 'rollback': {
        if (typeof event.version !== 'string' || !/^[a-f0-9-]{36}$/.test(event.version)) throw Error('回退版本无效')
        return { ok: true, data: await service.publish(actor, typeof event.revision === 'number' ? event.revision : NaN, String(event.note ?? ''), event.version) }
      }
      case 'history': return { ok: true, data: await service.history(actor) }
      case 'upload': {
        if (typeof event.source !== 'string' || !event.source.trim() || event.source.length > 200) throw Error('请填写图片来源版本和场景（不超过200字）')
        const file = validatePng(event.base64), id = randomUUID()
        const uploaded = await app.uploadFile({ cloudPath: `help-content/${module ? module + '/' : ''}${id}.png`, fileContent: file })
        const asset = { id: `asset:${id}`, fileId: uploaded.fileID, source: event.source, createdAt: new Date().toISOString() }
        await db.collection(collection).doc(`${prefix}asset-${id}`).set({ ...asset, kind: 'asset' })
        const urls = await app.getTempFileURL({ fileList: [{ fileID: uploaded.fileID, maxAge: 3600 }] })
        return { ok: true, data: { id: asset.id, url: urls.fileList[0]?.tempFileURL } }
      }
      default: throw Error('帮助操作不支持')
    }
  } catch (error) {
    // Do not expose SDK stack traces, credentials, request metadata or database details.
    const message = error instanceof Error && /^(请|内容|图片|帮助|回退|问题|步骤|分类|相关)/.test(error.message) ? error.message : '未能确认操作结果，请重新载入核对；当前编辑内容仍保留'
    return { ok: false, error: message }
  }
}
