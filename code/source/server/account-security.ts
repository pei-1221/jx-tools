import { recordStore, type RecordStore } from './record-store.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Store, password, equals, otp, newAccount, modules, type Account } from './store.ts';
export type Session = {
    id: string;
    account: string;
    csrf: string;
    expires: number;
    created?: number;
    lastSeen?: number;
    device?: string;
};
export type SecurityOptions = {
    origin: string;
    mailConfigured: boolean;
};
type Token = {
    account: string;
    purpose: string;
    expires: number;
    email?: string;
    oldConfirmed?: boolean;
    nextConfirmed?: boolean;
    secret?: string;
};
export type MailJob = {
    id: string;
    to: string;
    subject: string;
    message: string;
    created: number;
    expires: number;
    attempts: number;
    next: number;
    state: 'pending' | 'sent' | 'failed';
    sent?: number;
};
export class SecurityError extends Error {
    status: number;
    constructor(message: string, status = 400) { super(message); this.status = status; }
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const text = (value: unknown, max = 200) => typeof value === 'string' && value.length <= max ? value : '';
export const normalizeEmail = (value: unknown) => { const v = text(value, 254).trim().toLowerCase(); if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v))
    throw new SecurityError('请输入有效邮箱'); return v; };
export const maskEmail = (value = '') => value ? value.slice(0, 1) + '***@' + value.split('@')[1] : '';
function checkPassword(value: unknown) { const v = text(value); if (v.length < 14 || /^(.)\1+$/.test(v) || /^(password|123456|qwerty|administrator)/i.test(v))
    throw new SecurityError('密码需14—200位，请避免常见弱密码'); return v; }
export function base32(hex: string) { const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, value = 0, result = ''; for (const byte of Buffer.from(hex, 'hex')) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
        result += alphabet[(value >>> (bits - 5)) & 31];
        bits -= 5;
    }
} if (bits)
    result += alphabet[(value << (5 - bits)) & 31]; return result; }
export class AccountSecurity {
    store: RecordStore;
    options: SecurityOptions;
    constructor(store: Store | RecordStore, options: SecurityOptions) { this.store = recordStore(store); this.options = options; }
    async revoke(account: string, except?: string) { for (const s of await this.store.list<Session>('session'))
        if (s.account === account && s.id !== except)
            await this.store.delete('session', s.id); }
    private async invalidate(account: string) { for (const kind of ['security-token', 'email-change', 'enrollment'])
        for (const row of await this.store.entries<Token>(kind)) {
            const id = String(row.id);
            if ((await this.store.get<Token>(kind, id))?.account === account)
                await this.store.delete(kind, id);
        } }
    private async notify(account: Account, message: string) { if (account.emailVerified && account.email && this.options.mailConfigured)
        await this.queue(account.email, 'JX TOOLS 账号安全通知', message); }
    async queue(to: string, subject: string, message: string, expires = Date.now() + 86400000) {
        if (!this.options.mailConfigured)
            throw new SecurityError('邮件服务尚未配置，暂不能执行此操作', 503);
        const id = randomUUID();
        await this.store.put('mail', id, { id, to, subject, message, created: Date.now(), expires, attempts: 0, next: Date.now(), state: 'pending' } satisfies MailJob);
    }
    private async token(account: string, purpose: string, email?: string, minutes = 15) {
        for (const r of await this.store.entries<Token>('security-token')) {
            const id = String(r.id), t = await this.store.get<Token>('security-token', id);
            if (t?.account === account && t.purpose === purpose)
                await this.store.delete('security-token', id);
        }
        const raw = randomBytes(32).toString('hex');
        await this.store.put('security-token', digest(raw), { account, purpose, email, expires: Date.now() + minutes * 60000 } satisfies Token);
        return raw;
    }
    private async readToken(raw: unknown, purpose?: string) {
        const key = digest(text(raw)), t = await this.store.get<Token>('security-token', key);
        if (!t || t.expires < Date.now() || (purpose && t.purpose !== purpose))
            throw new SecurityError('链接无效或已过期，请重新申请');
        const a = await this.store.get<Account>('account', t.account);
        if (!a || a.disabled)
            throw new SecurityError('链接无效或已过期，请重新申请');
        return { key, t, a };
    }
    private link(token: string) { return this.options.origin + '/#/admin?token=' + token; }
    private async proof(a: Account, body: Record<string, unknown>, withPassword = true) {
        if (withPassword && !equals(password(text(body.password), a.salt), a.hash))
            throw new SecurityError('密码或验证凭据无效', 403);
        const code = text(body.proof).trim();
        if (/^\d{6}$/.test(code)) {
            const offset = [-1, 0, 1].find(n => equals(otp(a.totp, Date.now() + n * 30000), code));
            if (offset === undefined)
                throw new SecurityError('密码或验证凭据无效', 403);
            const key = a.id + ':security:' + Math.floor((Date.now() + offset * 30000) / 30000);
            if (!await this.store.insert('otp', key, { expires: Date.now() + 90000 }))
                throw new SecurityError('验证码已使用，请等待下一组', 403);
        }
        else {
            const hash = digest(code.toUpperCase().replaceAll('-', ''));
            if (!a.recovery?.includes(hash))
                throw new SecurityError('密码或验证凭据无效', 403);
            a.recovery = a.recovery.filter(x => x !== hash);
            await this.store.put('account', a.id, a);
        }
    }
    /** Call inside the login transaction; consumes recovery code once. */
    async loginRecovery(a: Account, code: unknown) { await this.proof(a, { proof: code }, false); }
    private async recovery(a: Account) { const codes = Array.from({ length: 8 }, () => randomBytes(16).toString('hex').toUpperCase()); a.recovery = codes.map(digest); await this.store.put('account', a.id, a); return codes; }
    async profile(a: Account, current: Session) {
        return { name: a.name, role: a.role, email: maskEmail(a.email), emailVerified: !!a.emailVerified, recoveryRemaining: a.recovery?.length ?? 0, mailConfigured: this.options.mailConfigured,
            sessions: (await this.store.list<Session>('session')).filter(s => s.account === a.id && s.expires > Date.now()).map(s => ({ id: digest(s.id), device: s.device ?? '未知设备', created: s.created, lastSeen: s.lastSeen, expires: s.expires, current: s.id === current.id })) };
    }
    async requestReset(identifier: unknown) {
        if (!this.options.mailConfigured)
            throw new SecurityError('邮件服务尚未配置，请联系主管理员', 503);
        const name = text(identifier, 254).trim().toLowerCase(), a = (await this.store.list<Account>('account')).find(a => (a.name.toLowerCase() === name || a.email === name) && !a.disabled && !a.pending && a.emailVerified);
        if (a?.email)
            await this.store.transaction(async () => { const token = await this.token(a.id, 'reset'); await this.queue(a.email!, 'JX TOOLS 重置密码', this.link(token), Date.now() + 900000); });
        return { message: '如果账号与已验证邮箱匹配，将发送重置邮件。请检查收件箱。' };
    }
    async inspect(raw: unknown) { const { t } = await this.readToken(raw); return { purpose: t.purpose }; }
    async complete(raw: unknown, body: Record<string, unknown>) {
        // The read, proof consumption and change all commit together; failures retain valid credentials.
        let result: Record<string, unknown> = { ok: true };
        await this.store.transaction(async () => {
            const { key, t, a } = await this.readToken(raw);
            await this.store.put('account', a.id, a);
            if (t.purpose === 'reset') {
                const pass = checkPassword(body.newPassword);
                await this.proof(a, body, false);
                a.salt = randomBytes(24).toString('hex');
                a.hash = password(pass, a.salt);
                await this.store.put('account', a.id, a);
                await this.revoke(a.id);
                await this.invalidate(a.id);
                await this.notify(a, '密码已重置，全部会话已退出。');
            }
            else if (t.purpose === 'invite') {
                if (!a.pending)
                    throw new SecurityError('邀请已失效');
                const draft = await this.store.get<Token>('enrollment', key);
                if (!draft?.secret || draft.expires < Date.now() || ![-1, 0, 1].some(n => equals(otp(draft.secret!, Date.now() + n * 30000), text(body.code))))
                    throw new SecurityError('请先绑定验证器并填写有效验证码');
                const replacement = newAccount(a.name, checkPassword(body.newPassword), a.role, a.modules, draft.secret);
                const active = { ...a, ...replacement, id: a.id, email: t.email, emailVerified: true, pending: false, disabled: false };
                await this.store.put('account', a.id, active);
                result = { ok: true, recoveryCodes: await this.recovery(active) };
                await this.invalidate(a.id);
                await this.revoke(a.id);
                await this.notify(active, '账号已激活。');
            }
            else if (t.purpose === 'email-new' || t.purpose === 'email-old') {
                const change = await this.store.get<Token>('email-change', a.id);
                if (!change || change.expires < Date.now() || change.email !== t.email)
                    throw new SecurityError('邮箱更换已失效');
                if (t.purpose === 'email-new')
                    change.nextConfirmed = true;
                else
                    change.oldConfirmed = true;
                await this.store.put('email-change', a.id, change);
                if (change.oldConfirmed && change.nextConfirmed) {
                    await this.assertEmailAvailable(change.email!, a.id);
                    await this.notify(a, '账号绑定邮箱已更换。');
                    a.email = change.email;
                    a.emailVerified = true;
                    await this.store.put('account', a.id, a);
                    await this.invalidate(a.id);
                    await this.revoke(a.id);
                    await this.notify(a, '新邮箱已绑定。');
                    result = { ok: true, message: '邮箱已更新，请重新登录。' };
                }
                else
                    result = { ok: true, message: '此邮箱已验证，请继续验证另一个邮箱。' };
            }
            else
                throw new SecurityError('无效操作');
            await this.store.delete('security-token', key);
            await this.store.audit(a.name, '完成安全验证', t.purpose);
        });
        return result;
    }
    async invitationEnrollment(raw: unknown) {
        return this.store.transaction(async () => {
            const { key, t, a } = await this.readToken(raw, 'invite');
            await this.store.put('account', a.id, a);
            let draft = await this.store.get<Token>('enrollment', key);
            if (!draft) {
                draft = { account: t.account, purpose: 'invite', secret: randomBytes(20).toString('hex'), expires: t.expires };
                await this.store.put('enrollment', key, draft);
            }
            return { key: base32(draft.secret!) };
        });
    }
    private async assertEmailAvailable(email: string, except?: string) { if ((await this.store.list<Account>('account')).some(a => a.id !== except && a.email === email))
        throw new SecurityError('该邮箱暂不可使用'); }
    async action(a: Account, session: Session, action: string, body: Record<string, unknown>) {
        const result: Record<string, unknown> = { ok: true };
        await this.store.transaction(async () => {
            // Reload after a previous action may have consumed a recovery code.
            a = (await this.store.get<Account>('account', a.id))!;
            const live = await this.store.get<Session>('session', session.id);
            if (!a || a.disabled || a.pending || !live || live.account !== a.id || live.expires <= Date.now())
                throw new SecurityError('会话已失效，请重新登录', 401);
            await this.store.put('account', a.id, a);
            await this.store.put('session', live.id, live);
            if (action === 'revoke-session') {
                const target = (await this.store.list<Session>('session')).find(s => s.account === a.id && digest(s.id) === body.id);
                if (!target)
                    throw new SecurityError('会话不存在', 404);
                await this.store.delete('session', target.id);
            }
            else if (action === 'revoke-others')
                await this.revoke(a.id, session.id);
            else {
                await this.proof(a, body);
                if (action === 'password') {
                    const pass = checkPassword(body.newPassword);
                    a.salt = randomBytes(24).toString('hex');
                    a.hash = password(pass, a.salt);
                    await this.store.put('account', a.id, a);
                    await this.revoke(a.id);
                    await this.invalidate(a.id);
                    await this.notify(a, '登录密码已修改，全部会话已退出。');
                    result.relogin = true;
                }
                else if (action === 'recovery') {
                    result.recoveryCodes = await this.recovery(a);
                    await this.notify(a, '恢复码已重新生成，旧恢复码失效。');
                }
                else if (action === 'totp-start') {
                    const secret = randomBytes(20).toString('hex');
                    await this.store.put('enrollment', session.id, { account: a.id, purpose: 'totp', secret, expires: Date.now() + 600000 });
                    result.key = base32(secret);
                }
                else if (action === 'totp-finish') {
                    const draft = await this.store.get<Token>('enrollment', session.id);
                    if (!draft?.secret || draft.account !== a.id || draft.expires < Date.now() || ![-1, 0, 1].some(n => equals(otp(draft.secret!, Date.now() + n * 30000), text(body.code))))
                        throw new SecurityError('新验证器验证码无效或设置已过期');
                    a.totp = draft.secret;
                    await this.store.put('account', a.id, a);
                    result.recoveryCodes = await this.recovery(a);
                    await this.invalidate(a.id);
                    await this.revoke(a.id);
                    result.relogin = true;
                    await this.notify(a, '验证器已更换，旧恢复码失效，全部会话已退出。');
                }
                else if (action === 'email') {
                    const email = normalizeEmail(body.email);
                    if (email === a.email && a.emailVerified)
                        throw new SecurityError('该邮箱已验证');
                    await this.assertEmailAvailable(email, a.id);
                    if (!this.options.mailConfigured)
                        throw new SecurityError('邮件服务尚未配置', 503);
                    await this.store.put('email-change', a.id, { account: a.id, purpose: 'email', email, oldConfirmed: !a.emailVerified, nextConfirmed: false, expires: Date.now() + 900000 });
                    const next = await this.token(a.id, 'email-new', email);
                    await this.queue(email, 'JX TOOLS 验证新邮箱', this.link(next), Date.now() + 900000);
                    if (a.emailVerified && a.email) {
                        const old = await this.token(a.id, 'email-old', email);
                        await this.queue(a.email, 'JX TOOLS 确认更换邮箱', this.link(old), Date.now() + 900000);
                    }
                    result.message = a.emailVerified ? '验证邮件已排队发送到旧、新邮箱，请分别确认。' : '验证邮件已排队发送，请确认邮箱。';
                }
                else
                    throw new SecurityError('不支持的操作');
            }
            await this.store.audit(a.name, '账号安全操作', action);
        });
        return result;
    }
    async invite(actor: Account, body: Record<string, unknown>, session?: Session) {
        if (actor.role !== 'owner')
            throw new SecurityError('没有此操作权限', 403);
        let result: Record<string, unknown> = { ok: true };
        await this.store.transaction(async () => {
            const fresh = (await this.store.get<Account>('account', actor.id))!;
            if (!fresh || fresh.disabled || fresh.pending || fresh.role !== 'owner')
                throw new SecurityError('账号权限已改变', 403);
            await this.store.put('account', fresh.id, fresh);
            if (session) {
                const live = await this.store.get<Session>('session', session.id);
                if (!live || live.account !== fresh.id || live.expires <= Date.now()) throw new SecurityError('会话已失效', 401);
                await this.store.put('session', live.id, live);
            }
            await this.proof(fresh, body);
            const email = normalizeEmail(body.email);
            let target = body.id ? await this.store.get<Account>('account', text(body.id)) : undefined;
            if (body.id && !target)
                throw new SecurityError('账号不存在', 404);
            if (target?.role === 'owner')
                throw new SecurityError('主管理员恢复需受控运维处理');
            if (target && !target.pending && text(body.reason, 500).trim().length < 4)
                throw new SecurityError('请填写身份核实依据和恢复原因');
            await this.assertEmailAvailable(email, target?.id);
            if (!target) {
                if (!['viewer', 'operator'].includes(text(body.role)) || !Array.isArray(body.modules) || !body.modules.every(m => modules.includes(m)))
                    throw new SecurityError('权限无效');
                if ((await this.store.list<Account>('account')).some(a => a.name === body.name))
                    throw new SecurityError('账号已存在');
                target = newAccount(text(body.name), randomBytes(32).toString('hex'), body.role as 'viewer' | 'operator', body.modules as string[], randomBytes(20).toString('hex'));
            }
            await this.notify(target, '主管理员已发起账号恢复，原会话已撤销。若非本人申请，请联系主管理员。');
            target.pending = true;
            target.disabled = false;
            target.email = email;
            target.emailVerified = false;
            target.recovery = [];
            await this.store.put('account', target.id, target);
            await this.revoke(target.id);
            await this.invalidate(target.id);
            const token = await this.token(target.id, 'invite', email, 24 * 60);
            await this.queue(email, 'JX TOOLS 管理账号邀请', this.link(token), Date.now() + 86400000);
            await this.store.audit(actor.name, '发送账号邀请/恢复', target.name + (body.reason ? '；原因：' + text(body.reason, 500) : ''));
            result = { ok: true, message: '邀请已排队发送，有效期24小时。' };
        });
        return result;
    }
}
