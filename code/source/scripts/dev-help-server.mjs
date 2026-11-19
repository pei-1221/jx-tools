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
  /** 返回状态副本，避免调用者直接更改测试存储。 */
  state: async () => globalThis.structuredClone(state), /* 按修订号查询帮助版本，缺失时返回空值。 */ revision: async id => revisions.find(/* 匹配指定的帮助版本标识。 */ r => r.id === id) ?? null,
  /** 按较新优先的顺序返回帮助修订历史副本。 */
  revisions: async () => [...revisions].reverse(), /* 按标识读取内存图片，缺失时返回空值。 */ asset: async id => assets.get(id) ?? null,
  /** 串行排队执行帮助写事务，避免测试并发写入互相覆盖。 */
  transaction: work => {
    const next = queue.then(/* 成功后提交草稿和修订快照，失败时保留原状态。 */ async () => {
      let draft = globalThis.structuredClone(state); const versions = [...revisions]
      const result = await work({ /* 读取当前事务的草稿副本。 */ state: async () => draft, /* 在事务中查询目标修订，不存在则返回空值。 */ revision: async id => revisions.find(/* 定位与目标修订号相同的版本。 */ r => r.id === id) ?? null,
        /** 更新事务中的草稿，提交前不影响外部状态。 */
        putState: async value => { draft = value }, /* 向事务内的历史副本追加修订。 */ putRevision: async value => { versions.push(value) } })
      state = draft; revisions = versions; return result
    })
    queue = next.catch(/* 保持事务队列可继续处理后续工作，同时让本次调用方接收失败。 */ () => {}); return next
  },
}
const service = new HelpService(store, new Set(helpArticles.flatMap(/* 汇总各篇内置帮助使用的截图。 */ a => a.steps.map(/* 提取操作步骤关联的截图标识。 */ s => s.shot))), new Set(['test-editor']))
/** 生成帮助正文所引用图片的访问地址映射。 */
function images(document) { return Object.fromEntries(imageIds(document).map(/* 把图片标识与内存资源地址配对。 */ id => [id, assets.get(id)?.url])) }
http.createServer(/* 用回环 HTTP 模拟帮助读取、编辑和发布接口。 */ async (req, res) => {
  const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'http://127.0.0.1:5180', 'Access-Control-Allow-Headers': 'Content-Type,Authorization', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Cache-Control': 'no-store' }
  /** 写入 JSON 状态及响应头后结束本地测试响应。 */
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
}).listen(5181, '127.0.0.1', /* 开始监听后提示帮助接口仅在本机内存运行。 */ () => process.stdout.write('Synthetic help test API: http://127.0.0.1:5181 (memory only)\n'))
