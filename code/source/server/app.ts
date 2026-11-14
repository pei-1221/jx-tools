import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Sessions, RateLimit, passwordMatches } from './auth.ts'
import { SupportStore, ServiceError } from './store.ts'
import {
  supportLimits,
  validateFeedback,
  validateUpdate,
} from '../src/admin/contracts.ts'

export type ServerConfig = {
  origin: string
  adminUser: string
  passwordHash: string
  dbPath: string
  distPath: string
}
async function body(
  request: IncomingMessage,
  max: number = supportLimits.bodyBytes,
): Promise<unknown> {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? ''))
    throw new ServiceError(415, '请使用 JSON 请求。')
  if (Number(request.headers['content-length']) > max)
    throw new ServiceError(413, '提交内容超过容量限制。')
  const chunks: Buffer[] = []
  let size = 0
  for await (const value of request) {
    const chunk = Buffer.from(value as Uint8Array)
    size += chunk.length
    if (size > max) throw new ServiceError(413, '提交内容超过容量限制。')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new ServiceError(400, '请求内容损坏。')
  }
}
function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ServiceError(400, '请求格式无效。')
  return value as Record<string, unknown>
}
function json(response: ServerResponse, value: unknown, status = 200) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
  })
  response.end(JSON.stringify(value))
}
export function createSupportServer(config: ServerConfig) {
  const origin = new URL(config.origin)
  if (
    origin.origin !== config.origin ||
    !['http:', 'https:'].includes(origin.protocol) ||
    (origin.protocol !== 'https:' &&
      !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname))
  )
    throw Error('非本机服务必须配置 HTTPS 的完整 PUBLIC_ORIGIN。')
  if (
    !config.adminUser ||
    !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(config.passwordHash)
  )
    throw Error('管理员配置无效，请先初始化。')
  const store = new SupportStore(config.dbPath),
    sessions = new Sessions(),
    limits = new RateLimit()
  const secure = origin.protocol === 'https:' ? '; Secure' : ''
  const cookie = (value: string, maxAge: number) =>
    `jx_admin=${value}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${maxAge}${secure}`
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('X-Frame-Options', 'DENY')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    )
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self' blob:; worker-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    )
    if (secure)
      response.setHeader('Strict-Transport-Security', 'max-age=31536000')
    void handle(request, response).catch((error) => {
      if (response.headersSent) {
        response.end()
        return
      }
      const expected = error instanceof ServiceError
      json(
        response,
        {
          error: expected
            ? error.message
            : '服务暂时无法处理，请重试；已保存内容保留。',
        },
        expected ? error.status : 500,
      )
    })
  })
  server.requestTimeout = 15_000
  server.headersTimeout = 10_000
  server.maxHeadersCount = 50
  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (request.headers.host !== origin.host)
      throw new ServiceError(403, '请求来源无效。')
    const url = new URL(request.url ?? '/', config.origin),
      path = url.pathname,
      method = request.method ?? 'GET'
    if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method))
      throw new ServiceError(405, '不支持此操作。')
    if (method !== 'GET' && request.headers.origin !== config.origin)
      throw new ServiceError(403, '请从本站页面提交。')
    const address = request.socket.remoteAddress ?? 'unknown'
    if (path === '/api/support/config' && method === 'GET') {
      json(response, {
        enabled: true,
        service: 'jx-tools-support-v1',
        limits: supportLimits,
      })
      return
    }
    if (path === '/api/feedback' && method === 'POST') {
      if (!limits.allow('submit:' + address, 10, 3600_000))
        throw new ServiceError(429, '提交过于频繁，请稍后再试。')
      const input = await body(request)
      let value
      try {
        value = validateFeedback(input)
      } catch (e) {
        throw new ServiceError(
          400,
          e instanceof Error ? e.message : '反馈无效。',
        )
      }
      json(response, store.submit(value), 201)
      return
    }
    if (path === '/api/feedback/lookup' && method === 'POST') {
      if (!limits.allow('lookup:' + address, 60, 60_000))
        throw new ServiceError(429, '查询过于频繁。')
      const input = record(await body(request, 4096))
      if (
        typeof input.id !== 'string' ||
        typeof input.key !== 'string' ||
        input.id.length > 100 ||
        input.key.length > 100
      )
        throw new ServiceError(400, '查询凭据无效。')
      json(response, store.lookup(input.id, input.key))
      return
    }
    if (path === '/api/admin/login' && method === 'POST') {
      if (
        !limits.allow('login:' + address, 10, 15 * 60_000) ||
        !limits.allow('login-all', 100, 15 * 60_000)
      )
        throw new ServiceError(429, '登录尝试过多，请15分钟后再试。')
      const input = record(await body(request, 4096))
      const valid = await passwordMatches(input.password, config.passwordHash)
      if (input.user !== config.adminUser || !valid)
        throw new ServiceError(401, '账号或密码错误。')
      const old = request.headers.cookie?.match(
        /(?:^|;\s*)jx_admin=([^;]+)/,
      )?.[1]
      if (old) sessions.remove(old)
      const session = sessions.issue()
      response.setHeader('Set-Cookie', cookie(session.key, 8 * 3600))
      store.audit(config.adminUser, '登录后台')
      json(response, { user: config.adminUser, csrf: session.csrf })
      return
    }
    if (path.startsWith('/api/admin/')) {
      const key =
        request.headers.cookie?.match(/(?:^|;\s*)jx_admin=([^;]+)/)?.[1] ?? ''
      const session = sessions.read(key)
      if (!session) {
        response.setHeader('Set-Cookie', cookie('', 0))
        throw new ServiceError(401, '登录已过期，请重新登录。')
      }
      if (method !== 'GET' && request.headers['x-csrf-token'] !== session.csrf)
        throw new ServiceError(403, '操作校验失效，请刷新页面。')
      if (path === '/api/admin/session' && method === 'GET') {
        json(response, { user: config.adminUser, csrf: session.csrf })
        return
      }
      if (path === '/api/admin/logout' && method === 'POST') {
        sessions.remove(key)
        response.setHeader('Set-Cookie', cookie('', 0))
        store.audit(config.adminUser, '退出后台')
        json(response, { ok: true })
        return
      }
      if (path === '/api/admin/dashboard' && method === 'GET') {
        json(response, store.dashboard())
        return
      }
      if (path === '/api/admin/tickets' && method === 'GET') {
        json(response, store.list(url.searchParams))
        return
      }
      if (path === '/api/admin/audit' && method === 'GET') {
        json(response, { rows: store.auditList() })
        return
      }
      if (path === '/api/admin/system' && method === 'GET') {
        json(response, {
          version: 'V41 Admin 1',
          storage: 'SQLite',
          origin: config.origin,
          sessionIdleMinutes: 30,
          sessionMaxHours: 8,
          limits: supportLimits,
          scope: '仅用户明确提交的反馈及报表；不采集本地项目、浏览记录或密码。',
        })
        return
      }
      const match = path.match(
        /^\/api\/admin\/tickets\/([a-f0-9-]{36})(?:\/(export|report))?$/,
      )
      if (match) {
        const [, id, action] = match
        if (!action && method === 'GET') {
          json(response, store.detail(id, config.adminUser))
          return
        }
        if (!action && method === 'PATCH') {
          const raw = await body(request, 64 * 1024)
          let update
          try {
            update = validateUpdate(raw)
          } catch (e) {
            throw new ServiceError(
              400,
              e instanceof Error ? e.message : '更新无效。',
            )
          }
          json(response, store.update(id, update, config.adminUser))
          return
        }
        if (action === 'export' && method === 'POST') {
          const data = store.detail(id, config.adminUser)
          store.audit(config.adminUser, '导出反馈', id)
          json(response, data)
          return
        }
        if (action === 'report' && method === 'DELETE') {
          const raw = record(await body(request, 4096))
          if (raw.confirm !== id || !Number.isSafeInteger(raw.revision))
            throw new ServiceError(400, '请填写完整反馈编号确认删除。')
          json(
            response,
            store.removeReport(id, Number(raw.revision), config.adminUser),
          )
          return
        }
      }
      throw new ServiceError(404, '接口不存在。')
    }
    if (path.startsWith('/api/')) throw new ServiceError(404, '接口不存在。')
    if (
      method !== 'GET' ||
      !(
        path === '/' ||
        path === '/index.html' ||
        /^\/assets\/[\w-]+\.(?:js|css)$/.test(path)
      )
    )
      throw new ServiceError(404, '页面不存在。')
    const file = path === '/' ? 'index.html' : path.slice(1)
    let bytes
    try {
      bytes = await readFile(join(config.distPath, file))
    } catch {
      throw new ServiceError(404, '静态页面不存在，请先构建。')
    }
    response.setHeader(
      'Content-Type',
      file.endsWith('.js')
        ? 'application/javascript; charset=utf-8'
        : file.endsWith('.css')
          ? 'text/css; charset=utf-8'
          : 'text/html; charset=utf-8',
    )
    response.end(bytes)
  }
  server.on('close', () => store.close())
  return { server, store }
}
