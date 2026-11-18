import cloudbase from '@cloudbase/node-sdk'
import process from 'node:process'
import { randomUUID } from 'node:crypto'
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
const admins = new Set((process.env.HELP_ADMIN_UIDS ?? '').split(',').map(x => x.trim()).filter(Boolean))
const builtins = new Set(helpArticles.flatMap(a => a.steps.map(s => s.shot)))
const store: HelpStore = {
  state: () => read<HelpState>(db.collection(collection).doc('state')),
  revision: id => read<HelpRevision>(db.collection(collection).doc(`version-${id}`)),
  asset: id => read<Asset>(db.collection(collection).doc(id.replace(':', '-'))),
  revisions: async () => (await db.collection(collection).where({ kind: 'version' }).orderBy('createdAt', 'desc').limit(100).get()).data as HelpRevision[],
  transaction: async <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => {
    const tx = await db.startTransaction()
    try {
      const c = tx.collection(collection)
      const result = await work({ state: () => read<HelpState>(c.doc('state'), true), revision: id => read<HelpRevision>(c.doc(`version-${id}`), true),
        putState: async state => { await c.doc('state').set({ ...state, kind: 'state' }) },
        putRevision: async rev => { await c.doc(`version-${rev.id}`).set({ ...rev, kind: 'version' }) } })
      await tx.commit(); return result
    } catch (error) { await tx.rollback('help operation failed'); throw error }
  },
}
const service = new HelpService(store, builtins, admins)
function logFailure(operation: string, error: unknown) {
  const candidate = error && typeof error === 'object' && 'code' in error ? error.code : undefined
  const code = typeof candidate === 'string' && /^[A-Z][A-Z0-9_.-]{0,79}$/.test(candidate) ? candidate : 'UNCLASSIFIED'
  // Record only a bounded SDK code, never messages, payloads, credentials or stacks.
  console.error(JSON.stringify({ event: 'help-service-failure', operation, code,
    shapeMismatch: error instanceof Error && error.message === 'Database response invalid' }))
}
async function images(document: HelpDocument) {
  const ids = imageIds(document), output: Record<string, string> = {}
  // Batch URL requests; never return private draft assets through the public route.
  for (let offset = 0; offset < ids.length; offset += 50) {
    const assets = await Promise.all(ids.slice(offset, offset + 50).map(id => store.asset(id)))
    if (assets.some(a => !a)) throw Error('图片缺失')
    const valid = assets.filter((a): a is Asset => !!a)
    const result = await app.getTempFileURL({ fileList: valid.map(a => ({ fileID: a.fileId, maxAge: 3600 })) })
    for (const a of valid) {
      const url = result.fileList.find(f => f.fileID === a.fileId)?.tempFileURL
      if (url && url.startsWith('https://')) output[a.id] = url
    }
  }
  return output
}
/** SDK identity is read exclusively from the trusted CloudBase invocation context. */
export async function main(event: Record<string, unknown>) {
  const http = typeof event.httpMethod === 'string'
  if (http) {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': process.env.HELP_PUBLIC_ORIGIN ?? 'https://jianxutools.cn', 'X-Content-Type-Options': 'nosniff' }
    if (event.httpMethod !== 'GET') return { statusCode: 405, headers, body: JSON.stringify({ error: '只允许读取已发布帮助' }) }
    try {
      const version = await service.publicVersion()
      return { statusCode: version ? 200 : 404, headers, body: JSON.stringify(version ? { version: version.id, document: version.document, images: await images(version.document) } : { error: '尚未发布' }) }
    } catch (error) { logFailure('public-read', error); return { statusCode: 503, headers, body: JSON.stringify({ error: '帮助服务暂不可用' }) } }
  }
  try {
    const identity = app.auth().getUserInfo()
    const actor = { uid: identity.uid, anonymous: identity.isAnonymous }
    requireAdmin(actor, admins)
    switch (event.action) {
      case 'read': { const state = await service.read(actor); return { ok: true, data: { state, images: state ? await images(state.draft) : {} } } }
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
        const uploaded = await app.uploadFile({ cloudPath: `help-content/${id}.png`, fileContent: file })
        const asset = { id: `asset:${id}`, fileId: uploaded.fileID, source: event.source, createdAt: new Date().toISOString() }
        await db.collection(collection).doc(`asset-${id}`).set({ ...asset, kind: 'asset' })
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
