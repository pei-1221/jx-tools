import { maintenance, maintenanceAction } from './maintenance.ts'
import { AccountSecurity, SecurityError, type Session } from './account-security.ts'
import { publicSecurityRoute, privateSecurityRoute } from './security-routes.ts'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { Store, newAccount, password, equals, validOtp, modules, usage, metrics, type Account, type Usage } from './store.ts'

type Item = { id: string; module: string; status: string; at: string; [key: string]: unknown }
export type Options = { origin: string; secure: boolean; trustProxy?: boolean; mailConfigured?: boolean; allowLegacyAccountCreation?: boolean }
export function createApp(store: Store, options: Options) {
  const security = new AccountSecurity(store,{origin:options.origin,mailConfigured:options.mailConfigured??false})
  const limits = new Map<string, { n: number; until: number }>()
  function limited(key: string, max: number) {
    const now = Date.now(); for (const [k,v] of limits) if (v.until < now) limits.delete(k)
    const item = limits.get(key) ?? { n: 0, until: now + 60000 }; item.n++; limits.set(key, item)
    return item.n > max
  }
  const safe = (a: Account) => ({ id: a.id, name: a.name, role: a.role, modules: a.modules, disabled: a.disabled, pending:!!a.pending })
  const server = createServer((req, res) => { void handle(req, res).catch(e => send(res, e instanceof SecurityError ? e.status : 500, { error: e instanceof SecurityError ? e.message : '服务暂时不可用，请稍后重试' })) })
  server.requestTimeout = 10000
  server.headersTimeout = 5000
  server.keepAliveTimeout = 5000
  return server
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff')
    const url = new URL(req.url ?? '/', options.origin); const route = url.pathname
    if (route === '/api/health' && req.method === 'GET') { store.db.prepare('SELECT 1').get(); return send(res, 200, { ok: true }) }
    if (!route.startsWith('/api/')) return send(res, 404, { error: '不存在' })
    const ip = options.trustProxy ? String(req.headers['x-real-ip'] ?? req.socket.remoteAddress) : req.socket.remoteAddress ?? 'unknown'
    if (limited(ip, 300)) return send(res, 429, { error: '请求过于频繁，请稍后再试' })
    if (req.method !== 'GET' && (req.headers.origin !== options.origin || !req.headers['content-type']?.startsWith('application/json'))) return send(res, 403, { error: '请求来源无效' })
    const cookie = req.headers.cookie?.match(/(?:^|;\s*)jx_admin=([a-f0-9]{64})(?:;|$)/)?.[1]
    const session = cookie ? store.get<Session>('session', cookie) : undefined
    const account = session && session.expires > Date.now() ? store.get<Account>('account', session.account) : undefined
    const actor = account && !account.disabled && !account.pending && ['owner','operator','viewer'].includes(account.role) ? account : undefined
    if (req.method === 'GET' && route === '/api/public/config') return send(res, 200, { online: true, modules: modules.map(id => store.get('module', id) ?? { id, enabled: id === 'attendance' }) })
    let body: Record<string, unknown> = {}
    if (req.method !== 'GET') {
      try { let data = ''; for await (const chunk of req) { data += String(chunk); if (Buffer.byteLength(data) > 16384) return send(res, 413, { error: '内容过长' }) } body = JSON.parse(data) as Record<string, unknown>; if (!body || Array.isArray(body) || typeof body !== 'object') throw new Error() }
      catch { return send(res, 400, { error: '请求格式错误' }) }
    }
    if (route === '/api/public/events' && req.method === 'POST') {
      try {
        const event = usage(body)
        if (event.module !== 'attendance' || store.get<{enabled:boolean}>('module',event.module)?.enabled === false) return send(res, 200, { accepted: false })
        // One terminal result per operation prevents retries changing success/failure counts.
        const key = event.operation + ':' + (event.outcome === 'start' ? 'start' : 'terminal')
        store.insert('event', key, event)
        return send(res, 200, { accepted: true })
      } catch { return send(res, 400, { error: '统计字段无效' }) }
    }
    if (route === '/api/public/feedback' && req.method === 'POST') {
      if (limited('feedback:' + ip, 5)) return send(res, 429, { error: '提交过于频繁，请稍后再试' })
      if (Object.keys(body).some(k => !['id','module','stage','version','description','contact'].includes(k)) || typeof body.id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(body.id) || !modules.includes(body.module as typeof modules[number]) || typeof body.description !== 'string' || body.description.trim().length < 2 || body.description.length > 2000 || typeof body.contact !== 'string' || body.contact.length > 120 || !['visit','import','rules','review','export'].includes(String(body.stage)) || !/^[\d.]{1,20}$/.test(String(body.version))) return send(res, 400, { error: '请填写有效的问题描述，最多2000字' })
      store.insert('feedback', body.id, { ...body, status: '待处理', at: new Date().toISOString(), note: '' })
      return send(res, 200, { id: body.id })
    }
    if(req.method==='POST' && ['/api/auth/reset-request','/api/auth/link-info','/api/auth/link-complete','/api/auth/invite-enrollment'].includes(route)) {
      if(limited('security-public:'+ip,10) || limited('security-target:'+createHash('sha256').update(String(body.token??body.identifier??'').slice(0,254).toLowerCase()).digest('hex'),10))return send(res,429,{error:'尝试过多，请稍后重试'})
      return send(res,200,publicSecurityRoute(security,route,body))
    }
    if (route === '/api/auth/login' && req.method === 'POST') {
      if (limited('login:' + ip, 8) || limited('login-name:'+String(body.name??'').slice(0,80).toLowerCase(),8)) return send(res, 429, { error: '尝试过多，请稍后再试' })
      const user = store.list<Account>('account').find(a => a.name === body.name)
      const candidate = password(String(body.password ?? '').slice(0,200), user?.salt ?? 'invalid-account-salt')
      if (!user || user.disabled || user.pending || !['owner','operator','viewer'].includes(user.role) || !equals(candidate, user.hash) || (!body.recovery && !validOtp(user.totp, String(body.otp ?? '')))) return send(res, 401, { error: '账号、密码或验证码错误' })
      if(body.recovery)store.transaction(()=>security.loginRecovery(user,body.recovery))
      const replay = user.id + ':' + String(body.otp)
      if (!body.recovery && (store.get<{expires:number}>('otp', replay)?.expires ?? 0) > Date.now()) return send(res, 401, { error: '验证码已使用，请等待下一组验证码' })
      store.put('otp', replay, { expires: Date.now() + 90000 })
      for (const s of store.list<Session>('session')) if (s.expires < Date.now()) store.delete('session', s.id)
      const id = randomBytes(32).toString('hex'), csrf = randomBytes(32).toString('hex')
      store.put('session', id, { id, account: user.id, csrf, expires: Date.now() + 8 * 3600000, created:Date.now(),lastSeen:Date.now(),device:deviceName(req.headers['user-agent']??'') })
      store.audit(user.name, '登录', user.id)
      res.setHeader('Set-Cookie', `jx_admin=${id}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=28800${options.secure ? '; Secure' : ''}`)
      return send(res, 200, { account: safe(user), csrf })
    }
    if (!actor || !session) return send(res, 401, { error: '请登录管理后台' })
    if (req.method !== 'GET' && !equals(String(req.headers['x-csrf-token'] ?? ''), session.csrf)) return send(res, 403, { error: '会话校验失败，请重新登录' })
    if (route === '/api/auth/me' && req.method === 'GET') return send(res, 200, { account: safe(actor), csrf: session.csrf })
    if (route === '/api/auth/logout' && req.method === 'POST') { store.delete('session', session.id); res.setHeader('Set-Cookie','jx_admin=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0'); return send(res, 200, { ok: true }) }
    if (route === '/api/account/profile' && req.method==='GET') return send(res,200,security.profile(actor,session))
    if(req.method==='POST' && (route.startsWith('/api/account/') || route==='/api/admin/invite')) {
      if(limited('security-account:'+actor.id,8))return send(res,429,{error:'尝试过多，请稍后重试'})
      return send(res,200,privateSecurityRoute(security,route,body,actor,session))
    }
    if(!session.lastSeen || Date.now()-session.lastSeen>60000)store.put('session',session.id,{...session,lastSeen:Date.now()})
    if(route==='/api/admin/maintenance') {
      if(actor.role!=='owner')return send(res,403,{error:'没有此操作权限'})
      if(req.method==='GET')return send(res,200,maintenance(store,!!options.mailConfigured))
      if(req.method==='POST'){try{return send(res,200,maintenanceAction(store,security,actor,body))}catch{return send(res,400,{error:'操作未完成，请确认邮件服务已配置且本人邮箱已验证'})}}
    }
    const scope = (m: string) => modules.includes(m as typeof modules[number]) && (actor.role === 'owner' || actor.modules.includes(m))
    const module = url.searchParams.get('module') ?? 'all'
    if (module !== 'all' && !scope(module)) return send(res, 403, { error: '没有该模块权限' })
    const from = url.searchParams.get('from') ?? '2000-01-01', to = url.searchParams.get('to') ?? new Date(Date.now()+8*3600000).toISOString().slice(0,10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || from > to) return send(res,400,{error:'日期范围无效'})
    const dateOf = (at: string) => new Date(new Date(at).getTime() + 8 * 3600000).toISOString().slice(0,10)
    const filtered = <T extends {module:string;at:string}>(rows:T[]) => rows.filter(e => scope(e.module) && (module === 'all' || e.module === module) && dateOf(e.at) >= from && dateOf(e.at) <= to)
    function paged<T>(rows:T[]) {
      if(!url.searchParams.has('page'))return rows.slice(0,100)
      const page=Number(url.searchParams.get('page')),size=25
      if(!Number.isSafeInteger(page)||page<1||page>100000)throw new SecurityError('页码无效')
      return {rows:rows.slice((page-1)*size,page*size),total:rows.length,page,pageSize:size}
    }
    if (route === '/api/admin/overview' && req.method === 'GET') {
      const all = store.list<Usage>('event'), events = filtered(all), summary = metrics(events)
      const versions = [...new Set(events.map(e => e.version))]
      const first = new Map<string,string>(); for (const e of all.filter(e => scope(e.module))) { const date = dateOf(e.at); if (!first.has(e.device) || first.get(e.device)! > date) first.set(e.device,date) }
      const newDevices = new Set(events.filter(e => first.get(e.device)! >= from).map(e => e.device)).size
      const failures = events.filter(e => e.outcome === 'failure')
      const suggestions = failures.length ? [...new Set(failures.map(e => e.code))].slice(0,3).map(code => ({ id: code, title: code + ' 操作失败', evidence: `${failures.filter(e => e.code === code).length}次失败`, certainty: '已确认错误', action: '查看错误发生阶段和版本，复现后修复；比较修复前后的同阶段成功率。', metric: '同阶段成功率、失败次数', status: store.get<{status:string}>('improvement',code)?.status ?? '待处理' })) : summary.flowStarts >= 30 && summary.flowCompleted / summary.flowStarts < 0.5 ? [{ id: 'FLOW_DROP', title: '开始处理后完成导出的比例偏低', evidence: `${summary.flowStarts}次流程中${summary.flowCompleted}次完成导出`, certainty: '可能原因', action: '结合反馈检查离开最多的步骤，先验证是否仅预览无需导出，再决定改动。', metric: '同批流程导出完成率', status: store.get<{status:string}>('improvement','FLOW_DROP')?.status ?? '待处理' }] : []
      return send(res, 200, { ...summary, newDevices, returningDevices: summary.devices - newDevices, versions, suggestions, insufficient: summary.flowStarts < 30, modules: modules.filter(id => scope(id) && (module === 'all' || id === module)).map(id => ({ id, integrated: id === 'attendance', enabled: store.get<{enabled:boolean}>('module',id)?.enabled ?? id === 'attendance', ...metrics(events.filter(e => e.module === id)) })) })
    }
    if (route === '/api/admin/feedback' && req.method === 'GET') return send(res, 200, paged(filtered(store.list<Item>('feedback'))))
    if (route === '/api/admin/errors' && req.method === 'GET') return send(res, 200, paged(filtered(store.list<Usage>('event')).filter(e => e.outcome === 'failure').map(e => ({ id:e.id, module:e.module, stage:e.stage, code:e.code, version:e.version, at:e.at, status:store.get<{status:string}>('error-state',e.id)?.status ?? '待处理',note:store.get<{note:string}>('error-state',e.id)?.note ?? '' }))))
    if (route === '/api/admin/modules' && req.method === 'GET' && actor.role === 'owner') return send(res, 200, modules.filter(id => scope(id) && (module === 'all' || id === module)).map(id => ({ id, integrated:id === 'attendance', enabled: store.get<{enabled:boolean}>('module',id)?.enabled ?? id === 'attendance' })))
    if (route === '/api/admin/accounts' && req.method === 'GET' && actor.role === 'owner') return send(res, 200, store.list<Account>('account').map(safe))
    if (route === '/api/admin/audit' && req.method === 'GET' && actor.role === 'owner') return send(res, 200, paged(store.list<{at:string}>('audit').filter(e=>dateOf(e.at)>=from&&dateOf(e.at)<=to)))
    if (req.method === 'POST' && ['/api/admin/feedback','/api/admin/errors','/api/admin/improvements'].includes(route)) {
      if (actor.role === 'viewer' || (route.endsWith('improvements') && actor.role !== 'owner')) return send(res, 403, { error: '没有修改权限' })
      const kind = route.endsWith('feedback') ? 'feedback' : route.endsWith('errors') ? 'error-state' : 'improvement'
      const id = String(body.id ?? ''), status = String(body.status ?? '')
      if (!['待处理','处理中','待验证','已完成'].includes(status) || String(body.note ?? '').length > 2000) return send(res,400,{error:'处理状态无效'})
      const item = kind === 'feedback' ? store.get<Item>('feedback',id) : kind === 'error-state' ? store.list<Usage>('event').find(e => e.id === id && e.outcome === 'failure') : { id, module: 'attendance' }
      if (!item || !scope(item.module)) return send(res,404,{error:'记录不存在'})
      store.transaction(() => { store.put(kind,id,{...item,status,note:String(body.note ?? '')}); store.audit(actor.name,'更新处理状态',kind + ':' + id) })
      return send(res,200,{ok:true})
    }
    if (req.method === 'POST' && route === '/api/admin/modules' && actor.role === 'owner') {
      if (body.id !== 'attendance' || typeof body.enabled !== 'boolean') return send(res,400,{error:'模块尚未接入'})
      store.transaction(() => { store.put('module','attendance',{enabled:body.enabled}); store.audit(actor.name,'更改统计采集开关','attendance') })
      return send(res,200,{ok:true})
    }
    if (req.method === 'POST' && route === '/api/admin/accounts' && actor.role === 'owner') {
      // Account administration requires a fresh authenticator code, not just a stolen session.
      if (!validOtp(actor.totp,String(body.verify ?? ''))) return send(res,403,{error:'请输入当前验证器验证码'})
      try {
        if(!body.id && !options.allowLegacyAccountCreation) return send(res,400,{error:'请通过邮件邀请创建账号'})
        const existing = body.id ? store.get<Account>('account',String(body.id)) : undefined
        if (body.id && !existing) return send(res,404,{error:'账号不存在'})
        if (existing?.role === 'owner') return send(res,400,{error:'主管理员由服务器维护，不可在此停用或降权'})
        if (!['operator','viewer'].includes(String(body.role)) || !Array.isArray(body.modules) || !body.modules.every(m => modules.includes(m))) return send(res,400,{error:'权限无效'})
        if (!existing && store.list<Account>('account').some(a => a.name === body.name)) return send(res,409,{error:'账号已存在'})
        const next = existing ? {...existing,role:body.role as 'operator'|'viewer',modules:body.modules as string[],disabled:body.disabled === true} : {...newAccount(String(body.name),String(body.password),body.role as 'operator'|'viewer',body.modules as string[],String(body.totp)),disabled:body.disabled === true}
        store.transaction(() => { store.put('account',next.id,next); for (const s of store.list<Session>('session')) if (s.account === next.id) store.delete('session',s.id); store.audit(actor.name,existing ? '更新账号权限' : '创建账号',next.name) })
        return send(res,200,safe(next))
      } catch { return send(res,400,{error:'账号格式无效；密码至少14位，验证器密钥需40位十六进制'}) }
    }
    return send(res,403,{error:'没有此操作权限'})
  }
}
function send(res:ServerResponse, status:number, body:unknown) { if (!res.headersSent) { res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify(body)) } }

function deviceName(ua:string) { const browser=ua.includes('Edg/')?'Edge':ua.includes('Chrome/')?'Chrome':ua.includes('Firefox/')?'Firefox':ua.includes('Safari/')?'Safari':'浏览器'; const os=ua.includes('Windows')?'Windows':ua.includes('Android')?'Android':/iPhone|iPad/.test(ua)?'iOS':ua.includes('Mac')?'macOS':ua.includes('Linux')?'Linux':'未知系统';return browser+' · '+os }
