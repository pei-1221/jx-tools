import { limited as sharedLimit } from './rate-limit.ts';
import { staticSite } from './static-site.ts';
import { recordStore, type RecordStore } from './record-store.ts';
import { maintenance, maintenanceAction } from './maintenance.ts';
import { AccountSecurity, SecurityError, type Session } from './account-security.ts';
import { publicSecurityRoute, privateSecurityRoute } from './security-routes.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { Store, password, equals, validOtp, modules, usage, metrics, type Account, type Usage } from './store.ts';
type Item = {
    id: string;
    module: string;
    status: string;
    at: string;
    [key: string]: unknown;
};
export type Options = {
    origin: string;
    publicOrigin?: string;
    secure: boolean;
    trustProxy?: boolean;
    mailConfigured?: boolean;
    staticRoot?: string;
};
/** 建立统一后台 HTTP 服务，从配置选择静态入口、数据库和安全策略。 */
export function createApp(source: Store | RecordStore, options: Options) {
    const serveStatic = options.staticRoot ? staticSite(options.staticRoot) : undefined;
    const store = recordStore(source);
    const security = new AccountSecurity(store, { origin: options.origin, mailConfigured: options.mailConfigured ?? false });
    /** 按共享存储中的计数检查请求是否超限。 */
    const limited = (key: string, max: number) => sharedLimit(store, key, max);
    /** 提取可向客户端公开的账号字段。 */
    const safe = (a: Account) => ({ id: a.id, name: a.name, role: a.role, modules: a.modules, disabled: a.disabled, pending: !!a.pending });
    const server = createServer(/* 将请求交给路由处理器，并集中接住异步失败。 */ (req, res) => { void handle(req, res).catch(/* 保留可公开的业务错误，对其他异常返回统一的服务错误。 */ e => send(res, e instanceof SecurityError ? e.status : 500, { error: e instanceof SecurityError ? e.message : '服务暂时不可用，请稍后重试' })); });
    server.requestTimeout = 10000;
    server.headersTimeout = 5000;
    server.keepAliveTimeout = 5000;
    return server;
    /** 分派健康、公开和已登录接口，按操作校验来源、会话及模块权限。 */
    async function handle(req: IncomingMessage, res: ServerResponse) {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const url = new URL(req.url ?? '/', options.origin);
        const route = url.pathname;
        if (route === '/api/health' && req.method === 'GET') {
            await store.health();
            return send(res, 200, { ok: true });
        }
        if (!route.startsWith('/api/') && serveStatic?.(req, res, route)) return;
        if (!route.startsWith('/api/'))
            return send(res, 404, { error: '不存在' });
        const ip = options.trustProxy ? String(req.headers['x-real-ip'] ?? req.socket.remoteAddress) : req.socket.remoteAddress ?? 'unknown';
        if (await limited(ip, 300))
            return send(res, 429, { error: '请求过于频繁，请稍后再试' });
        // 仅用户站的匿名统计写入可使用它自己的源；管理操作仍校验后台源。
        const publicEvent = route === '/api/public/events' && !!options.publicOrigin && req.headers.origin === options.publicOrigin;
        if (req.method !== 'GET' && ((!publicEvent && req.headers.origin !== options.origin) || !req.headers['content-type']?.startsWith('application/json')))
            return send(res, 403, { error: '请求来源无效' });
        const cookie = req.headers.cookie?.match(/(?:^|;\s*)jx_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
        const session = cookie ? await store.get<Session>('session', cookie) : undefined;
        const account = session && session.expires > Date.now() ? await store.get<Account>('account', session.account) : undefined;
        const actor = account && !account.disabled && !account.pending && ['owner', 'operator', 'viewer'].includes(account.role) ? account : undefined;
        if (req.method === 'GET' && route === '/api/public/config')
            return send(res, 200, { online: true, modules: await Promise.all(modules.map(/* 读取模块开关，未配置时仅考勤默认启用。 */ async (id) => await store.get('module', id) ?? { id, enabled: id === 'attendance' })) });
        let body: Record<string, unknown> = {};
        if (req.method !== 'GET') {
            try {
                const chunks: Buffer[] = [];
                let size = 0;
                for await (const chunk of req) {
                    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                    size += bytes.length;
                    if (size > 16384)
                        return send(res, 413, { error: '内容过长' });
                    chunks.push(bytes);
                }
                const data = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
                body = JSON.parse(data) as Record<string, unknown>;
                if (!body || Array.isArray(body) || typeof body !== 'object')
                    throw new Error();
            }
            catch {
                return send(res, 400, { error: '请求格式错误' });
            }
        }
        if (route === '/api/public/events' && req.method === 'POST') {
            try {
                const event = usage(body);
                if (event.module !== 'attendance' || (await store.get<{
                    enabled: boolean;
                }>('module', event.module))?.enabled === false)
                    return send(res, 200, { accepted: false });
                // One terminal result per operation prevents retries changing success/failure counts.
                const key = event.operation + ':' + (event.outcome === 'start' ? 'start' : 'terminal');
                await store.insert('event', key, event);
                return send(res, 200, { accepted: true });
            }
            catch {
                return send(res, 400, { error: '统计字段无效' });
            }
        }
        if (route === '/api/public/feedback' && req.method === 'POST') {
            if (await limited('feedback:' + ip, 5))
                return send(res, 429, { error: '提交过于频繁，请稍后再试' });
            if (Object.keys(body).some(/* 检查反馈对象是否含约定范围之外的字段。 */ k => !['id', 'module', 'stage', 'version', 'description', 'contact'].includes(k)) || typeof body.id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(body.id) || !modules.includes(body.module as typeof modules[number]) || typeof body.description !== 'string' || body.description.trim().length < 2 || body.description.length > 2000 || typeof body.contact !== 'string' || body.contact.length > 120 || !['visit', 'import', 'rules', 'review', 'export'].includes(String(body.stage)) || !/^[\d.]{1,20}$/.test(String(body.version)))
                return send(res, 400, { error: '请填写有效的问题描述，最多2000字' });
            await store.insert('feedback', body.id, { ...body, status: '待处理', at: new Date().toISOString(), note: '' });
            return send(res, 200, { id: body.id });
        }
        if (req.method === 'POST' && ['/api/auth/reset-request', '/api/auth/link-info', '/api/auth/link-complete', '/api/auth/invite-enrollment'].includes(route)) {
            if (await limited('security-public:' + ip, 10) || await limited('security-target:' + createHash('sha256').update(String(body.token ?? body.identifier ?? '').slice(0, 254).toLowerCase()).digest('hex'), 10))
                return send(res, 429, { error: '尝试过多，请稍后重试' });
            return send(res, 200, await publicSecurityRoute(security, route, body));
        }
        if (route === '/api/auth/login' && req.method === 'POST') {
            if (await limited('login:' + ip, 8) || await limited('login-name:' + String(body.name ?? '').slice(0, 80).toLowerCase(), 8))
                return send(res, 429, { error: '尝试过多，请稍后再试' });
            const user = (await store.list<Account>('account')).find(/* 按提交的账号名查找登录记录。 */ a => a.name === body.name);
            const candidate = password(String(body.password ?? '').slice(0, 200), user?.salt ?? 'invalid-account-salt');
            if (!user || user.disabled || user.pending || !['owner', 'operator', 'viewer'].includes(user.role) || !equals(candidate, user.hash) || (!body.recovery && !validOtp(user.totp, String(body.otp ?? ''))))
                return send(res, 401, { error: '账号、密码或验证码错误' });
            const id = randomBytes(32).toString('hex'), csrf = randomBytes(32).toString('hex');
            await store.transaction(/* 事务内重验账号状态、登记一次性验证码、创建会话和审计。 */ async () => {
                const fresh = await store.get<Account>('account', user.id);
                if (!fresh || fresh.disabled || fresh.pending || fresh.hash !== user.hash || fresh.totp !== user.totp)
                    throw new SecurityError('账号状态已改变，请重新登录', 401);
                await store.put('account', fresh.id, fresh);
                if (body.recovery) await security.loginRecovery(fresh, body.recovery);
                else {
                    const replay = user.id + ':' + String(body.otp);
                    if (((await store.get<{ expires: number }>('otp', replay))?.expires ?? 0) > Date.now())
                        throw new SecurityError('验证码已使用，请等待下一组验证码', 401);
                    await store.put('otp', replay, { expires: Date.now() + 90000 });
                }
                for (const previous of await store.list<Session>('session'))
                    if (previous.expires < Date.now()) await store.delete('session', previous.id);
                await store.put('session', id, { id, account: fresh.id, csrf, expires: Date.now() + 8 * 3600000, created: Date.now(), lastSeen: Date.now(), device: deviceName(req.headers['user-agent'] ?? '') });
                await store.audit(fresh.name, '登录', fresh.id);
            });
            res.setHeader('Set-Cookie', `jx_admin=${id}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=28800${options.secure ? '; Secure' : ''}`);
            return send(res, 200, { account: safe(user), csrf });
        }
        if (!actor || !session)
            return send(res, 401, { error: '请登录管理后台' });
        /** 在写事务内复核会话、角色和模块，并锁定对应版本的记录。 */
        async function assertCurrentActor() {
            const current = await store.get<Account>('account', actor!.id);
            const live = await store.get<Session>('session', session!.id);
            if (!current || current.disabled || current.pending || !live || live.expires <= Date.now() || live.account !== current.id || current.hash !== actor!.hash || current.role !== actor!.role || JSON.stringify(current.modules) !== JSON.stringify(actor!.modules))
                throw new SecurityError('权限或会话已改变，请重新登录', 401);
            await store.put('account', current.id, current);
            await store.put('session', live.id, live);
        }
        if (req.method !== 'GET' && !equals(String(req.headers['x-csrf-token'] ?? ''), session.csrf))
            return send(res, 403, { error: '会话校验失败，请重新登录' });
        if (route === '/api/auth/me' && req.method === 'GET')
            return send(res, 200, { account: safe(actor), csrf: session.csrf });
        if (route === '/api/auth/logout' && req.method === 'POST') {
            await store.delete('session', session.id);
            res.setHeader('Set-Cookie', 'jx_admin=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0');
            return send(res, 200, { ok: true });
        }
        if (route === '/api/account/profile' && req.method === 'GET')
            return send(res, 200, await security.profile(actor, session));
        if (req.method === 'POST' && (route.startsWith('/api/account/') || route === '/api/admin/invite')) {
            if (await limited('security-account:' + actor.id, 8))
                return send(res, 429, { error: '尝试过多，请稍后重试' });
            return send(res, 200, await privateSecurityRoute(security, route, body, actor, session));
        }
        if (!session.lastSeen || Date.now() - session.lastSeen > 60000)
            await store.transaction(/* 仅更新仍然存在的会话，避免恢复已撤销的会话。 */ async () => {
                const fresh = await store.get<Session>('session', session.id);
                if (fresh) await store.put('session', session.id, { ...fresh, lastSeen: Date.now() });
            });
        if (route === '/api/admin/maintenance') {
            if (actor.role !== 'owner')
                return send(res, 403, { error: '没有此操作权限' });
            if (req.method === 'GET')
                return send(res, 200, await maintenance(store, !!options.mailConfigured));
            if (req.method === 'POST') {
                try {
                    return send(res, 200, await store.transaction(/* 同一事务中重验操作者，再改变维护设置或创建测试邮件。 */ async () => { await assertCurrentActor(); return maintenanceAction(store, security, actor, body); }));
                }
                catch {
                    return send(res, 400, { error: '操作未完成，请确认邮件服务已配置且本人邮箱已验证' });
                }
            }
        }
        /** 判断当前账号能否访问一个已知模块。 */
        const scope = (m: string) => modules.includes(m as typeof modules[number]) && (actor.role === 'owner' || actor.modules.includes(m));
        const module = url.searchParams.get('module') ?? 'all';
        if (module !== 'all' && !scope(module))
            return send(res, 403, { error: '没有该模块权限' });
        const from = url.searchParams.get('from') ?? '2000-01-01', to = url.searchParams.get('to') ?? new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || from > to)
            return send(res, 400, { error: '日期范围无效' });
        /** 以北京时间转换事件所属日期，用于报表期间筛选。 */
        const dateOf = (at: string) => new Date(new Date(at).getTime() + 8 * 3600000).toISOString().slice(0, 10);
        /** 从事件集合筛出授权模块及起止日期内的记录。 */
        const filtered = <T extends {
            module: string;
            at: string;
        }>(rows: T[]) => rows.filter(/* 同时匹配账号范围、选中模块和包含两端的日期区间。 */ e => scope(e.module) && (module === 'all' || e.module === module) && dateOf(e.at) >= from && dateOf(e.at) <= to);
        /** 指定页码时返回每页二十五条，未指定时至多返回一百条。 */
        function paged<T>(rows: T[]) {
            if (!url.searchParams.has('page'))
                return rows.slice(0, 100);
            const page = Number(url.searchParams.get('page')), size = 25;
            if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
                throw new SecurityError('页码无效');
            return { rows: rows.slice((page - 1) * size, page * size), total: rows.length, page, pageSize: size };
        }
        if (route === '/api/admin/overview' && req.method === 'GET') {
            const all = await store.list<Usage>('event'), events = filtered(all), summary = metrics(events);
            const versions = [...new Set(events.map(/* 提取事件中的版本号，供汇总去重。 */ e => e.version))];
            const first = new Map<string, string>();
            for (const e of all.filter(/* 只使用可见模块的事件计算设备首次出现时间。 */ e => scope(e.module))) {
                const date = dateOf(e.at);
                if (!first.has(e.device) || first.get(e.device)! > date)
                    first.set(e.device, date);
            }
            const newDevices = new Set(events.filter(/* 按首次出现日期筛出本期新增设备的事件。 */ e => first.get(e.device)! >= from).map(/* 提取匿名设备标识，用于新增设备去重计数。 */ e => e.device)).size;
            const failures = events.filter(/* 选取失败事件，供错误原因聚合。 */ e => e.outcome === 'failure');
            const suggestions = failures.length ? await Promise.all([...new Set(failures.map(/* 提取失败代码，按代码合并改善建议。 */ e => e.code))].slice(0, 3).map(/* 按错误代码构建建议，附失败次数、处理状态和当前修订号。 */ async (code) => ({ id: code, revision: (await store.get<{revision?:number}>('improvement',code))?.revision??0, title: code + ' 操作失败', evidence: `${failures.filter(/* 计算当前建议所对应错误代码的出现次数。 */ e => e.code === code).length}次失败`, certainty: '已确认错误', action: '查看错误发生阶段和版本，复现后修复；比较修复前后的同阶段成功率。', metric: '同阶段成功率、失败次数', status: (await store.get<{
                    status: string;
                }>('improvement', code))?.status ?? '待处理' }))) : summary.flowStarts >= 30 && summary.flowCompleted / summary.flowStarts < 0.5 ? [{ id: 'FLOW_DROP', revision: (await store.get<{revision?:number}>('improvement','FLOW_DROP'))?.revision??0, title: '开始处理后完成导出的比例偏低', evidence: `${summary.flowStarts}次流程中${summary.flowCompleted}次完成导出`, certainty: '可能原因', action: '结合反馈检查离开最多的步骤，先验证是否仅预览无需导出，再决定改动。', metric: '同批流程导出完成率', status: (await store.get<{
                        status: string;
                    }>('improvement', 'FLOW_DROP'))?.status ?? '待处理' }] : [];
            return send(res, 200, { ...summary, newDevices, returningDevices: summary.devices - newDevices, versions, suggestions, insufficient: summary.flowStarts < 30, modules: await Promise.all(modules.filter(/* 选择账号有权查看且符合当前筛选的模块。 */ id => scope(id) && (module === 'all' || id === module)).map(/* 将模块采集开关、接入情况与本期指标合并。 */ async (id) => ({ id, integrated: id === 'attendance', enabled: (await store.get<{
                        enabled: boolean;
                    }>('module', id))?.enabled ?? id === 'attendance', ...metrics(events.filter(/* 只汇总当前模块的使用事件。 */ e => e.module === id)) }))) });
        }
        if (route === '/api/admin/feedback' && req.method === 'GET')
            return send(res, 200, paged(filtered(await store.list<Item>('feedback'))));
        if (route === '/api/admin/errors' && req.method === 'GET')
            return send(res, 200, paged(await Promise.all(filtered(await store.list<Usage>('event')).filter(/* 保留失败记录供错误列表展示。 */ e => e.outcome === 'failure').map(/* 将失败事件与后台记录的处理状态和版本号组合。 */ async (e) => ({ id: e.id, module: e.module, stage: e.stage, code: e.code, version: e.version, at: e.at, revision: (await store.get<{ revision?: number }>('error-state', e.id))?.revision ?? 0, status: (await store.get<{
                    status: string;
                }>('error-state', e.id))?.status ?? '待处理', note: (await store.get<{
                    note: string;
                }>('error-state', e.id))?.note ?? '' })))));
        if (route === '/api/admin/modules' && req.method === 'GET' && actor.role === 'owner')
            return send(res, 200, await Promise.all(modules.filter(/* 筛选当前查看范围内的模块配置。 */ id => scope(id) && (module === 'all' || id === module)).map(/* 读取模块的启用状态和是否已接入采集。 */ async (id) => ({ id, integrated: id === 'attendance', enabled: (await store.get<{
                    enabled: boolean;
                }>('module', id))?.enabled ?? id === 'attendance' }))));
        if (route === '/api/admin/accounts' && req.method === 'GET' && actor.role === 'owner')
            return send(res, 200, (await store.list<Account>('account')).map(safe));
        if (route === '/api/admin/audit' && req.method === 'GET' && actor.role === 'owner')
            return send(res, 200, paged((await store.list<{
                at: string;
            }>('audit')).filter(/* 按北京时间保留查询期间内的审计记录。 */ e => dateOf(e.at) >= from && dateOf(e.at) <= to)));
        if (req.method === 'POST' && ['/api/admin/feedback', '/api/admin/errors', '/api/admin/improvements'].includes(route)) {
            if (actor.role === 'viewer' || (route.endsWith('improvements') && actor.role !== 'owner'))
                return send(res, 403, { error: '没有修改权限' });
            const kind = route.endsWith('feedback') ? 'feedback' : route.endsWith('errors') ? 'error-state' : 'improvement';
            const id = String(body.id ?? ''), status = String(body.status ?? '');
            if (!['待处理', '处理中', '待验证', '已完成'].includes(status) || String(body.note ?? '').length > 2000)
                return send(res, 400, { error: '处理状态无效' });
            const item = kind === 'feedback' ? await store.get<Item>('feedback', id) : kind === 'error-state' ? (await store.list<Usage>('event')).find(/* 确保处理目标是相同编号的失败事件。 */ e => e.id === id && e.outcome === 'failure') : { id, module: 'attendance' };
            if (!item || !scope(item.module))
                return send(res, 404, { error: '记录不存在' });
            await store.transaction(/* 事务内重验权限和目标修订号，保存处理结果并登记操作。 */ async () => {
                await assertCurrentActor();
                const current = await store.get<Item & { revision?: number }>(kind, id);
                const expected = body.expectedRevision ?? 0;
                if (!Number.isSafeInteger(expected) || Number(expected) < 0 || (current?.revision ?? 0) !== expected)
                    throw new SecurityError('记录已被其他管理员更新，请刷新后重新编辑', 409);
                await store.put(kind, id, { ...item, ...current, status, note: String(body.note ?? ''), revision: Number(expected) + 1 });
                await store.audit(actor.name, '更新处理状态', kind + ':' + id);
            });
            return send(res, 200, { ok: true });
        }
        if (req.method === 'POST' && route === '/api/admin/modules' && actor.role === 'owner') {
            if (body.id !== 'attendance' || typeof body.enabled !== 'boolean')
                return send(res, 400, { error: '模块尚未接入' });
            await store.transaction(/* 同一事务更新考勤采集开关和审计记录。 */ async () => { await assertCurrentActor(); await store.put('module', 'attendance', { enabled: body.enabled }); await store.audit(actor.name, '更改统计采集开关', 'attendance'); });
            return send(res, 200, { ok: true });
        }
        if (req.method === 'POST' && route === '/api/admin/accounts' && actor.role === 'owner') {
            // Account administration requires a fresh authenticator code, not just a stolen session.
            if (!validOtp(actor.totp, String(body.verify ?? '')))
                return send(res, 403, { error: '请输入当前验证器验证码' });
            try {
                if (!body.id)
                    return send(res, 400, { error: '请通过邮件邀请创建账号' });
                const existing = await store.get<Account>('account', String(body.id));
                if (!existing)
                    return send(res, 404, { error: '账号不存在' });
                if (existing.role === 'owner')
                    return send(res, 400, { error: '主管理员由服务器维护，不可在此停用或降权' });
                if (!['operator', 'viewer'].includes(String(body.role)) || !Array.isArray(body.modules) || !body.modules.every(/* 验证分配给账号的每一个模块均有效。 */ m => modules.includes(m)))
                    return send(res, 400, { error: '权限无效' });
                const next = { ...existing, role: body.role as 'operator' | 'viewer', modules: body.modules as string[], disabled: body.disabled === true };
                await store.transaction(/* 在事务内复核账号、权限和名称冲突后更新账号与审计。 */ async () => {
                    await assertCurrentActor();
                    const latest = await store.get<Account>('account', next.id);
                    if (JSON.stringify(latest) !== JSON.stringify(existing)) throw new SecurityError('账号已被更新，请刷新后重试', 409);
                    await store.put('account', next.id, next);
                    for (const session of await store.list<Session>('session')) {
                        if (session.account === next.id) await store.delete('session', session.id);
                    }
                    await store.audit(actor.name, '更新账号权限', next.name);
                });
                return send(res, 200, safe(next));
            }
            catch (error) {
                if (error instanceof SecurityError) throw error;
                return send(res, 400, { error: '账号权限更新失败，请刷新后重试' });
            }
        }
        return send(res, 403, { error: '没有此操作权限' });
    }
}
/** 在尚未发送响应头时发送指定状态和 JSON 正文。 */
function send(res: ServerResponse, status: number, body: unknown) { if (!res.headersSent) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
} }
/** 从浏览器标识提取显示名称，供账号持有人辨认登录设备。 */
function deviceName(ua: string) { const browser = ua.includes('Edg/') ? 'Edge' : ua.includes('Chrome/') ? 'Chrome' : ua.includes('Firefox/') ? 'Firefox' : ua.includes('Safari/') ? 'Safari' : '浏览器'; const os = ua.includes('Windows') ? 'Windows' : ua.includes('Android') ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : ua.includes('Mac') ? 'macOS' : ua.includes('Linux') ? 'Linux' : '未知系统'; return browser + ' · ' + os; }
