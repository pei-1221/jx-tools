import { memberAction, freeReuseReceipt } from './membership.ts'
import { legalPage } from './legal-page.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { AccountError, EmailAccounts, sessionLifetime, mailPurposes, type MailPurpose } from './service.ts'
export type LegalTexts = { terms: string; privacy: string }

const fields: Record<string, readonly string[]> = {
  send: ['email', 'version', 'purpose'], verify: ['email', 'code', 'version', 'challenge', 'releaseOthers'],
  'password-login': ['email', 'password', 'version'], 'set-password': ['password', 'code', 'challenge', 'version'],
  reset: ['email', 'password', 'code', 'challenge', 'version'], 'change-password': ['current', 'password'],
  'change-email': ['email', 'oldChallenge', 'oldCode', 'challenge', 'code'], delete: ['challenge', 'code'],
  'revoke-others': [], logout: [],
  'member-start': ['module', 'task', 'owner'], 'member-renew': ['module', 'task', 'owner'], 'member-claim': ['module', 'task', 'owner'], 'member-cancel': ['module', 'task', 'owner'],
}

/** 独立的同源账号接口。正式服务使用安全 Cookie，浏览器端取不到会话令牌。 */
export function accountHttp(service: EmailAccounts, origin: string, legal: LegalTexts, memberEnabled = false, localWindows = false) {
  const secure = origin.startsWith('https://')
  if (new URL(origin).origin !== origin || (!secure && !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))) throw Error('账号服务需要 HTTPS 或本机回环地址')
  const cookieName = secure ? '__Host-jx-user' : 'jx-user-local'
  const cookie = (value: string, seconds: number) => cookieName + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + seconds + (secure ? '; Secure' : '')
  return async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    const send = (data: unknown) => res.end(JSON.stringify(data))
    try {
      const path = (req.url ?? '').split('?')[0]
      const token = (req.headers.cookie ?? '').split(/;\s*/).find(item => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1) ?? ''
      if (req.method === 'GET') {
        if (path === '/api/account/membership' && memberEnabled && !service.closedMailbox) {
          const balance = await service.withMember(token, (store, owner, now) => memberAction(store, owner, now, 'membership'))
          if (localWindows && 'memberUntil' in balance) {
            return send({memberUntil: balance.memberUntil, trial: balance.trial, packs: balance.packs})
          }
          return send(balance)
        }
        if (path === '/api/account/session') return send({ user: await service.session(token), version: service.version })
        if (path === '/api/account/terms' || path === '/api/account/privacy') {
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
          return res.end(path.endsWith('/terms') ? legalPage(legal.terms, '用户服务协议', localWindows) : legalPage(legal.privacy, '隐私政策', localWindows))
        }
      }
      const action = path.replace(/^\/api\/account\//, '')
      if (path !== '/api/account/' + action || !Object.hasOwn(fields, action) || req.method !== 'POST') throw new AccountError(404, '未找到此接口。')
      if (action.startsWith('member-') && !memberEnabled) throw new AccountError(404, '未找到此接口。')
      if (req.headers.origin !== origin || req.headers['content-type']?.split(';')[0] !== 'application/json') throw new AccountError(403, '请从本站发起账号操作。')
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 4096) throw new AccountError(413, '请求内容过大。')
        chunks.push(Buffer.from(chunk))
      }
      let body: Record<string, unknown>
      try { body = JSON.parse(Buffer.concat(chunks).toString()); if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error() }
      catch { throw new AccountError(400, '请求格式无效。') }
      if (Object.keys(body).some(key => !fields[action].includes(key) || (key === 'releaseOthers' ? typeof body[key] !== 'boolean' : typeof body[key] !== 'string'))) throw new AccountError(400, '请求包含无关字段。')
      if (service.closedMailbox && (!['send', 'verify', 'logout'].includes(action) || body.releaseOthers === true)) {
        throw new AccountError(403, '封闭验收仅开放验证码登录与退出。')
      }
      const peer = req.socket.remoteAddress ?? 'unknown'
      const proof = { code: body.code, challenge: body.challenge }
      const login = (result: Awaited<ReturnType<EmailAccounts['verify']>>) => {
        res.setHeader('Set-Cookie', cookie(result.token, sessionLifetime / 1000))
        return send({ user: result.user })
      }
      switch (action) {
        case 'member-start':
        case 'member-renew':
        case 'member-claim':
        case 'member-cancel':
          return send(await service.withMember(token, async (_store, owner) => {
            if (body.owner !== owner) throw new AccountError(409, '账号已切换，请重新打开任务。')
            return freeReuseReceipt(action, body.module, body.task)
          }))
        case 'send': {
          const purpose = (body.purpose ?? 'login') as MailPurpose
          if (!mailPurposes.includes(purpose)) throw new AccountError(400, '验证码用途无效。')
          return send(await service.send(body.email, body.version, peer, purpose, token))
        }
        case 'verify': return login(await service.verify(body.email, body.challenge, body.code, body.version, token, body.releaseOthers === true))
        case 'password-login': return login(await service.passwordLogin(body.email, body.password, body.version, peer, token))
        case 'change-password': return login(await service.changePassword(token, body.current, body.password, peer))
        case 'reset':
        case 'set-password': {
          const result = await service.passwordByCode(action, body.email, token, proof, body.password, body.version)
          return 'token' in result ? login(result) : send({ ok: true })
        }
        case 'change-email': return login(await service.changeEmail(token, body.email, { challenge: body.oldChallenge, code: body.oldCode }, proof))
        case 'revoke-others': return send({ user: await service.revokeOthers(token) })
        case 'delete': await service.erase(token, proof); break
        case 'logout': await service.revoke(token); break
      }
      res.setHeader('Set-Cookie', cookie('', 0))
      return send({ ok: true })
    } catch (error) {
      res.statusCode = error instanceof AccountError ? error.status : 503
      return send({ error: error instanceof AccountError ? error.message : '账号服务暂时无法连接，请重试。' })
    }
  }
}
