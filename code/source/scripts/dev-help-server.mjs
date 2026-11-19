// Explicit loopback acceptance fixture. Never deploy this synthetic authentication adapter.
import http from 'node:http'
import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { HelpService } from '../src/help-admin/server/service.ts'
import { validatePng } from '../src/help-admin/server/png.ts'
import { helpArticles } from '../src/attendance/help-content.ts'
import { imageIds } from '../src/help-admin/model.ts'
let state = null, revisions = [], queue = Promise.resolve()
const assets = new Map(), sessions = new Set()
const store = {
  state: async () => globalThis.structuredClone(state), revision: async id => revisions.find(r => r.id === id) ?? null,
  revisions: async () => [...revisions].reverse(), asset: async id => assets.get(id) ?? null,
  transaction: work => {
    const next = queue.then(async () => {
      let draft = globalThis.structuredClone(state); const versions = [...revisions]
      const result = await work({ state: async () => draft, revision: async id => revisions.find(r => r.id === id) ?? null,
        putState: async value => { draft = value }, putRevision: async value => { versions.push(value) } })
      state = draft; revisions = versions; return result
    })
    queue = next.catch(() => {}); return next
  },
}
const service = new HelpService(store, new Set(helpArticles.flatMap(a => a.steps.map(s => s.shot))), new Set(['test-editor']))
function images(document) { return Object.fromEntries(imageIds(document).map(id => [id, assets.get(id)?.url])) }
http.createServer(async (req, res) => {
  const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'http://127.0.0.1:5180', 'Access-Control-Allow-Headers': 'Content-Type,Authorization', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Cache-Control': 'no-store' }
  const send = (status, value) => { res.writeHead(status, headers); res.end(JSON.stringify(value)) }
  try {
    if (req.method === 'OPTIONS') return send(204, null)
    if (req.method === 'GET' && req.url === '/published') { const version = await service.publicVersion(); return send(version ? 200 : 404, version ? { version: version.id, document: version.document, images: images(version.document) } : null) }
    if (req.method !== 'POST' || req.headers.origin !== 'http://127.0.0.1:5180') return send(403, { ok: false, error: 'Forbidden' })
    const chunks = []; let size = 0
    for await (const chunk of req) { size += chunk.length; if (size > 1_600_000) return send(413, { ok: false, error: 'Too large' }); chunks.push(chunk) }
    const event = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (event.action === 'login') {
      if (event.username !== 'test-editor' || event.password !== 'local-test-only') return send(401, { ok: false, error: '测试账号不正确' })
      const token = randomUUID(); sessions.add(token); return send(200, { ok: true, data: token })
    }
    const actor = { uid: sessions.has(req.headers.authorization?.replace('Bearer ', '')) ? 'test-editor' : '', anonymous: false }
    await service.read(actor)
    let data
    switch (event.action) {
      case 'reset-fixture': state = null; revisions = []; assets.clear(); data = null; break
      case 'read': data = { state, images: state ? images(state.draft) : {} }; break
      case 'save': data = await service.save(actor, event.revision, event.document); break
      case 'publish': data = await service.publish(actor, event.revision, event.note); break
      case 'rollback': data = await service.publish(actor, event.revision, event.note, event.version); break
      case 'history': data = await service.history(actor); break
      case 'upload': {
        const png = validatePng(event.base64), id = `asset:${randomUUID()}`, url = `data:image/png;base64,${png.toString('base64')}`
        assets.set(id, { id, fileId: id, url }); data = { id, url }; break
      }
      default: throw Error('不支持的测试操作')
    }
    send(200, { ok: true, data })
  } catch (error) { send(400, { ok: false, error: error instanceof Error ? error.message : '失败' }) }
}).listen(5181, '127.0.0.1', () => process.stdout.write('Synthetic help test API: http://127.0.0.1:5181 (memory only)\n'))
