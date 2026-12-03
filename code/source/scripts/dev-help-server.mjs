// Explicit loopback acceptance fixture. Never deploy this synthetic authentication adapter.
import http from 'node:http'
import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { validatePng } from '../src/help-admin/server/png.ts'
const sessions = new Set()
import { fixtures } from './help-fixture.mjs'
http.createServer(/* 用回环 HTTP 模拟帮助读取、编辑和发布接口。 */ async (req, res) => {
  const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'http://127.0.0.1:5180', 'Access-Control-Allow-Headers': 'Content-Type,Authorization', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Cache-Control': 'no-store' }
  /** 写入 JSON 状态及响应头后结束本地测试响应。 */
  const send = (status, value) => { res.writeHead(status, headers); res.end(JSON.stringify(value)) }
  try {
    if (req.method === 'OPTIONS') return send(204, null)
    const url = new URL(req.url, 'http://127.0.0.1:5181')
    if (req.method === 'GET' && url.pathname === '/published') { const guide = url.searchParams.get('guide') ?? 'attendance'; if (!Object.hasOwn(fixtures,guide)) return send(404,null); const { service, images } = fixtures[guide]; const version = await service.publicVersion(); return send(version ? 200 : 404, version ? { guide, version: version.id, document: version.document, images: images(version.document) } : null) }
    if (req.method !== 'POST' || req.headers.origin !== 'http://127.0.0.1:5180') return send(403, { ok: false, error: 'Forbidden' })
    const chunks = []; let size = 0
    for await (const chunk of req) { size += chunk.length; if (size > 1_600_000) return send(413, { ok: false, error: 'Too large' }); chunks.push(chunk) }
    const event = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (event.action === 'login') {
      if (event.username !== 'test-editor' || event.password !== 'local-test-only') return send(401, { ok: false, error: '测试账号不正确' })
      const token = randomUUID(); sessions.add(token); return send(200, { ok: true, data: token })
    }
    const actor = { uid: sessions.has(req.headers.authorization?.replace('Bearer ', '')) ? 'test-editor' : '', anonymous: false }
    const action = String(event.action)
    const prefix = Object.keys(fixtures).find(name => action.startsWith(name + ':'))
    const { service, images, assets, reset } = fixtures[prefix ?? 'attendance']
    await service.read(actor)
    let data
    switch (prefix ? action.slice(prefix.length + 1) : action) {
      case 'reset-fixture': reset(); data = null; break
      case 'read': {
        const snapshot = await service.readerState(actor)
        data = { ...snapshot, images: { ...(snapshot.published && images(snapshot.published)), ...(snapshot.state && images(snapshot.state.draft)) } }
        break
      }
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
}).listen(5181, '127.0.0.1', /* 开始监听后提示帮助接口仅在本机内存运行。 */ () => process.stdout.write('Synthetic help test API: http://127.0.0.1:5181 (memory only)\n'))
