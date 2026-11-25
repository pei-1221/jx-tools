import { legalPage } from './legal-page.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { AccountError, EmailAccounts, sessionLifetime } from './service.ts'
export type LegalTexts = { terms: string; privacy: string }

/** 独立的同源账号接口。正式服务使用安全 Cookie，浏览器端取不到会话令牌。 */
export function accountHttp(service: EmailAccounts, origin: string, legal: LegalTexts) {
  const secure = origin.startsWith('https://')
  if (new URL(origin).origin !== origin || (!secure && !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))) throw Error('账号服务需要 HTTPS 或本机回环地址')
  const cookieName = secure ? '__Host-jx-user' : 'jx-user-local'
  const cookie = (value: string, seconds: number) => cookieName + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + seconds + (secure ? '; Secure' : '')
  return async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Type','application/json; charset=utf-8')
    const send = (data: unknown) => res.end(JSON.stringify(data))
    try {
      const path = (req.url ?? '').split('?')[0]
      const token = (req.headers.cookie ?? '').split(/;\s*/).find(item => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1) ?? ''
      if (req.method === 'GET') {
        if (path === '/api/account/session') return send({ user: await service.session(token), version: service.version })
        if (path === '/api/account/terms' || path === '/api/account/privacy') {
          res.setHeader('Content-Type','text/html; charset=utf-8')
          res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
          return res.end(path.endsWith('/terms') ? legalPage(legal.terms,'用户服务协议') : legalPage(legal.privacy,'隐私政策'))
        }
      }
      if (!['/api/account/send','/api/account/verify','/api/account/logout'].includes(path) || req.method !== 'POST') throw new AccountError(404,'未找到此接口。')
      if (req.headers.origin !== origin || req.headers['content-type']?.split(';')[0] !== 'application/json') throw new AccountError(403,'请从本站发起账号操作。')
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 2048) throw new AccountError(413,'请求内容过大。')
        chunks.push(Buffer.from(chunk))
      }
      let body: Record<string, unknown>
      try { body = JSON.parse(Buffer.concat(chunks).toString()); if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error() }
      catch { throw new AccountError(400,'请求格式无效。') }
      const fields = path.endsWith('/send') ? ['email','version'] : path.endsWith('/verify') ? ['email','code','version','challenge'] : []
      if (Object.keys(body).some(key => !fields.includes(key))) throw new AccountError(400,'请求包含无关字段。')
      if (path.endsWith('/logout')) {
        await service.revoke(token); res.setHeader('Set-Cookie',cookie('',0)); return send({ ok: true })
      }
      if (path.endsWith('/send')) return send(await service.send(body.email,body.version,req.socket.remoteAddress ?? 'unknown'))
      const { user, token: next } = await service.verify(body.email,body.challenge,body.code,body.version,token)
      res.setHeader('Set-Cookie',cookie(next,sessionLifetime / 1000))
      return send({ user })
    } catch (error) {
      res.statusCode = error instanceof AccountError ? error.status : 503
      return send({ error: error instanceof AccountError ? error.message : '账号服务暂时无法连接，请重试。' })
    }
  }
}
