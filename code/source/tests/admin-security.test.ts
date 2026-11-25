import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { Store, newAccount, otp, equals, password } from '../server/store.ts';
import { AccountSecurity, type Session, type MailJob } from '../server/account-security.ts';
import { Vault } from '../server/vault.ts';
import { mailWorker, sendMail } from '../server/mail.ts';
const secret = '1234567890123456789012345678901234567890', pass = 'secure-test-password-123';
/** 以 SHA-256 计算标记摘要，便于核对库内存储格式。 */
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** 以独立内存库构造所有者及账号安全服务，按场景启停邮件配置。 */
function fixture(mailConfigured = true) {
    const store = new Store(':memory:', randomBytes(32).toString('hex'));
    const owner = { ...newAccount('owner', pass, 'owner', ['attendance'], secret), email: 'owner@example.test', emailVerified: true, recovery: ['A'.repeat(32), 'B'.repeat(32), 'C'.repeat(32)].map(sha) };
    store.put('account', owner.id, owner);
    const session: Session = { id: 'session-one', account: owner.id, csrf: 'csrf', expires: Date.now() + 3600000 };
    store.put('session', session.id, session);
    return { store, owner, session, service: new AccountSecurity(store, { origin: 'https://example.test', mailConfigured }) };
}
/** 从测试发件箱按主题和可选收件地址取回验证链接。 */
function token(store: Store, subject: string, to?: string) { const mail = store.list<MailJob>('mail').find(/* 匹配主题以及指定的目标邮箱。 */ m => m.subject === subject && (!to || m.to === to))!; return new URLSearchParams(mail.message.split('?')[1]).get('token')!; }
void test('vault authenticates records, rejects tampering, wrong keys and swapped record identities', /* 篡改密文、调换记录身份或使用错误密钥时必须拒绝解密。 */ () => {
    const key = randomBytes(32).toString('hex'), vault = new Vault(key), sealed = vault.seal({ secret }, 'account:one');
    assert.ok(!sealed.includes(secret));
    assert.deepEqual(vault.open(sealed, 'account:one'), { secret });
    assert.throws(/* 替换记录身份再解密，检查密文绑定关系。 */ () => vault.open(sealed, 'account:two'));
    assert.throws(/* 使用另一把密钥解密，须拒绝读取。 */ () => new Vault(randomBytes(32).toString('hex')).open(sealed, 'account:one'));
    const bad = JSON.parse(sealed);
    bad.tag = '0'.repeat(32);
    assert.throws(/* 篡改认证封套后不能还原原始记录。 */ () => vault.open(JSON.stringify(bad), 'account:one'));
});
void test('password reset requires second factor, consumes link once, revokes sessions and persists only token digests', /* 重置密码需二次验证，一次性链接在用后废止，库中仅保留摘要。 */ async () => {
    const f = fixture();
    try {
        assert.deepEqual(await f.service.requestReset('missing'), await f.service.requestReset('owner'));
        const raw = token(f.store, 'JX TOOLS 重置密码');
        assert.equal(raw.length, 64);
        assert.ok(!JSON.stringify(f.store.list('security-token')).includes(raw));
        await assert.rejects(/* 错误的第二因素不得完成密码重置。 */ async () => await f.service.complete(raw, { newPassword: 'replacement-password-123', proof: 'wrong' }));
        assert.ok(f.store.get('session', f.session.id));
        await f.service.complete(raw, { newPassword: 'replacement-password-123', proof: 'A'.repeat(32) });
        const a = f.store.get<typeof f.owner>('account', f.owner.id)!;
        assert.ok(equals(password('replacement-password-123', a.salt), a.hash));
        assert.equal(a.recovery.length, 2);
        assert.equal(f.store.list('session').length, 0);
        await assert.rejects(/* 重用已消费的重置链接必须失败。 */ async () => await f.service.complete(raw, { newPassword: pass, proof: 'B'.repeat(32) }));
    }
    finally {
        f.store.close();
    }
});
void test('email change requires both mailbox links and preserves old address until complete', /* 更换邮箱需两个邮箱各自确认，全部完成前继续使用旧地址。 */ async () => {
    const f = fixture();
    try {
        await f.service.action(f.owner, f.session, 'email', { password: pass, proof: 'A'.repeat(32), email: 'next@example.test' });
        const next = token(f.store, 'JX TOOLS 验证新邮箱'), old = token(f.store, 'JX TOOLS 确认更换邮箱');
        await f.service.complete(next, {});
        assert.equal(f.store.get<typeof f.owner>('account', f.owner.id)!.email, 'owner@example.test');
        await f.service.complete(old, {});
        assert.equal(f.store.get<typeof f.owner>('account', f.owner.id)!.email, 'next@example.test');
        assert.equal(f.store.list('session').length, 0);
    }
    finally {
        f.store.close();
    }
});
void test('invitation requires recipient enrollment and cannot promote roles or reactivate owner', /* 邀请须由收件人登记，不能借邀请升级角色或恢复所有者。 */ async () => {
    const f = fixture();
    try {
        await assert.rejects(/* 检查邀请人不能指定越权角色。 */ async () => await f.service.invite(f.owner, { password: pass, proof: 'A'.repeat(32), name: 'new', email: 'new@example.test', role: 'owner', modules: ['attendance'] }));
        await f.service.invite(f.owner, { password: pass, proof: 'A'.repeat(32), name: 'new', email: 'new@example.test', role: 'viewer', modules: ['attendance'] });
        const raw = token(f.store, 'JX TOOLS 管理账号邀请');
        await assert.rejects(/* 错误的一次性验证码不得完成受邀注册。 */ async () => await f.service.complete(raw, { newPassword: pass, code: '000000' }));
        await f.service.invitationEnrollment(raw);
        const draft = f.store.list<{
            secret: string;
        }>('enrollment')[0];
        const result = await f.service.complete(raw, { newPassword: pass, code: otp(draft.secret) });
        assert.equal((result.recoveryCodes as string[]).length, 8);
        const a = f.store.list<typeof f.owner & {
            pending: boolean;
        }>('account').find(/* 按受邀账号名核对最终角色和激活状态。 */ a => a.name === 'new')!;
        assert.equal(a.role, 'viewer');
        assert.equal(a.pending, false);
        assert.equal(a.emailVerified, true);
        await assert.rejects(/* 同一注册凭证不得二次激活账号。 */ async () => await f.service.complete(raw, { newPassword: pass, code: otp(draft.secret) }));
    }
    finally {
        f.store.close();
    }
});
void test('recovery codes cannot be reused; failed transaction does not burn a valid recovery code', /* 恢复码仅可成功使用一次，失败事务应返还尚未消费的凭证。 */ async () => {
    const f = fixture();
    try {
        await assert.rejects(/* 新密码过短时事务失败，同一恢复码随后仍应可用。 */ async () => await f.service.action(f.owner, f.session, 'password', { password: pass, proof: 'A'.repeat(32), newPassword: 'short' }));
        const result = await f.service.action(f.owner, f.session, 'recovery', { password: pass, proof: 'A'.repeat(32) });
        assert.equal((result.recoveryCodes as string[]).length, 8);
        await assert.rejects(/* 恢复码已经成功使用一次，再次使用应失败。 */ async () => await f.service.action(f.owner, f.session, 'recovery', { password: pass, proof: 'A'.repeat(32) }));
        const other = { ...f.session, id: 'other', account: 'other-account' };
        f.store.put('session', 'other', other);
        await assert.rejects(/* 撤销不属于当前会话范围的标识应失败。 */ async () => await f.service.action(f.owner, f.session, 'revoke-session', { id: sha('other') }));
        assert.ok(f.store.get('session', 'other'));
        assert.ok(!JSON.stringify(await f.service.profile(f.owner, f.session)).includes(f.session.id));
    }
    finally {
        f.store.close();
    }
});
void test('missing mail configuration fails safely without modifying email or consuming proof', /* 缺少邮件配置时，应保留原邮箱及尚未使用的验证凭证。 */ async () => {
    const f = fixture(false);
    try {
        await assert.rejects(/* 未配置投递服务时，不得更改绑定邮箱。 */ async () => await f.service.action(f.owner, f.session, 'email', { password: pass, proof: 'A'.repeat(32), email: 'new@example.test' }));
        assert.equal(f.store.get<typeof f.owner>('account', f.owner.id)!.recovery.length, 3);
        await assert.rejects(/* 缺少可用邮件配置时不得发起重置。 */ async () => await f.service.requestReset('owner'));
        assert.equal(f.store.list('mail').length, 0);
    }
    finally {
        f.store.close();
    }
});
void test('outbox retries failures, expires old links and removes sensitive body after acceptance', /* 检查发件箱重试、过期链接和投递成功后的敏感正文清理。 */ async () => {
    const f = fixture(), config = { secretId: 'fake', secretKey: 'fake', region: 'ap-guangzhou', from: 'test@example.test', templateId: 1 };
    let calls = 0;
    const worker = mailWorker(f.store, config, /* 首次投递故意失败、再次投递确认接收，检验发件重试。 */ async () => { calls++; if (calls === 1)
        throw new Error('failure'); return 'accepted'; });
    try {
        await f.service.requestReset('owner');
        await worker.tick();
        const job = f.store.list<MailJob>('mail')[0];
        assert.equal(job.attempts, 1);
        assert.equal(job.state, 'pending');
        f.store.put('mail', job.id, { ...job, next: 0 });
        await worker.tick();
        const sent = f.store.get<MailJob>('mail', job.id)!;
        assert.equal(sent.state, 'sent');
        assert.equal(sent.message, '');
        let payload: Record<string, unknown> = {};
        await sendMail(config, job, (/* 捕获模拟邮件传输的请求正文并返回验收响应。 */ async (_url, init) => { payload = JSON.parse(String(init?.body)); return new Response(JSON.stringify({ Response: { MessageId: 'accepted' } })); }) as typeof fetch);
        assert.ok(payload.Template);
        assert.equal(payload.Simple, undefined);
    }
    finally {
        worker.stop();
        f.store.close();
    }
});
void test('expired and superseded reset links cannot consume a recovery code', /* 过期或已替换的重置链接不得消耗恢复码。 */ async () => {
    const f = fixture();
    try {
        await f.service.requestReset('owner');
        const first = token(f.store, 'JX TOOLS 重置密码');
        await f.service.requestReset('owner');
        await assert.rejects(/* 旧链接被替换后，读取旧申请应失败。 */ async () => await f.service.inspect(first));
        const second = token(f.store, 'JX TOOLS 重置密码'), id = sha(second);
        const record = f.store.get<Record<string, unknown>>('security-token', id)!;
        f.store.put('security-token', id, { ...record, expires: Date.now() - 1 });
        await assert.rejects(/* 尝试以过期重置链接完成流程，检查恢复码仍可用。 */ async () => await f.service.complete(second, { newPassword: pass, proof: 'A'.repeat(32) }));
        assert.equal(f.store.get<typeof f.owner>('account', f.owner.id)!.recovery.length, 3);
    }
    finally {
        f.store.close();
    }
});
void test('legacy database migration and encrypted backup restore preserve accounts and revoke access', /* 旧数据库迁移和加密备份恢复应保留账号并撤销原会话。 */ () => {
    const dir = mkdtempSync(join(tmpdir(), 'jx-security-')), source = join(dir, 'original.sqlite'), backup = join(dir, 'backup.sqlite'), restored = join(dir, 'restored.sqlite'), key = randomBytes(32).toString('hex');
    try {
        const account = newAccount('migration-owner', pass, 'owner', ['attendance'], secret);
        const legacy = new Store(source);
        legacy.put('account', account.id, account);
        legacy.put('session', 'old', { id: 'old' });
        legacy.close();
        const migrated = new Store(source, key);
        migrated.migrateEncryption();
        assert.equal(migrated.get<typeof account>('account', account.id)!.name, account.name);
        migrated.close();
        assert.ok(!readFileSync(source).includes(Buffer.from(secret)));
        const env = { ...process.env, JX_DATA_KEY: key };
        execFileSync(process.execPath, ['server/backup.ts', 'backup', source, backup], { env, stdio: 'pipe' });
        execFileSync(process.execPath, ['server/backup.ts', 'restore', backup, restored], { env, stdio: 'pipe' });
        const check = new Store(restored, key);
        assert.equal(check.list('session').length, 0);
        assert.equal(check.list('account').length, 1);
        check.close();
        const wrong = new Store(restored, randomBytes(32).toString('hex'));
        assert.throws(/* 用错误密钥读取迁移或恢复的账号记录应失败。 */ () => wrong.list('account'));
        wrong.close();
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
