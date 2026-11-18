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
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function fixture(mailConfigured = true) {
    const store = new Store(':memory:', randomBytes(32).toString('hex'));
    const owner = { ...newAccount('owner', pass, 'owner', ['attendance'], secret), email: 'owner@example.test', emailVerified: true, recovery: ['A'.repeat(32), 'B'.repeat(32), 'C'.repeat(32)].map(sha) };
    store.put('account', owner.id, owner);
    const session: Session = { id: 'session-one', account: owner.id, csrf: 'csrf', expires: Date.now() + 3600000 };
    store.put('session', session.id, session);
    return { store, owner, session, service: new AccountSecurity(store, { origin: 'https://example.test', mailConfigured }) };
}
function token(store: Store, subject: string, to?: string) { const mail = store.list<MailJob>('mail').find(m => m.subject === subject && (!to || m.to === to))!; return new URLSearchParams(mail.message.split('?')[1]).get('token')!; }
void test('vault authenticates records, rejects tampering, wrong keys and swapped record identities', () => {
    const key = randomBytes(32).toString('hex'), vault = new Vault(key), sealed = vault.seal({ secret }, 'account:one');
    assert.ok(!sealed.includes(secret));
    assert.deepEqual(vault.open(sealed, 'account:one'), { secret });
    assert.throws(() => vault.open(sealed, 'account:two'));
    assert.throws(() => new Vault(randomBytes(32).toString('hex')).open(sealed, 'account:one'));
    const bad = JSON.parse(sealed);
    bad.tag = '0'.repeat(32);
    assert.throws(() => vault.open(JSON.stringify(bad), 'account:one'));
});
void test('password reset requires second factor, consumes link once, revokes sessions and persists only token digests', async () => {
    const f = fixture();
    try {
        assert.deepEqual(await f.service.requestReset('missing'), await f.service.requestReset('owner'));
        const raw = token(f.store, 'JX TOOLS 重置密码');
        assert.equal(raw.length, 64);
        assert.ok(!JSON.stringify(f.store.list('security-token')).includes(raw));
        await assert.rejects(async () => await f.service.complete(raw, { newPassword: 'replacement-password-123', proof: 'wrong' }));
        assert.ok(f.store.get('session', f.session.id));
        await f.service.complete(raw, { newPassword: 'replacement-password-123', proof: 'A'.repeat(32) });
        const a = f.store.get<typeof f.owner>('account', f.owner.id)!;
        assert.ok(equals(password('replacement-password-123', a.salt), a.hash));
        assert.equal(a.recovery.length, 2);
        assert.equal(f.store.list('session').length, 0);
        await assert.rejects(async () => await f.service.complete(raw, { newPassword: pass, proof: 'B'.repeat(32) }));
    }
    finally {
        f.store.close();
    }
});
void test('email change requires both mailbox links and preserves old address until complete', async () => {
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
void test('invitation requires recipient enrollment and cannot promote roles or reactivate owner', async () => {
    const f = fixture();
    try {
        await assert.rejects(async () => await f.service.invite(f.owner, { password: pass, proof: 'A'.repeat(32), name: 'new', email: 'new@example.test', role: 'owner', modules: ['attendance'] }));
        await f.service.invite(f.owner, { password: pass, proof: 'A'.repeat(32), name: 'new', email: 'new@example.test', role: 'viewer', modules: ['attendance'] });
        const raw = token(f.store, 'JX TOOLS 管理账号邀请');
        await assert.rejects(async () => await f.service.complete(raw, { newPassword: pass, code: '000000' }));
        await f.service.invitationEnrollment(raw);
        const draft = f.store.list<{
            secret: string;
        }>('enrollment')[0];
        const result = await f.service.complete(raw, { newPassword: pass, code: otp(draft.secret) });
        assert.equal((result.recoveryCodes as string[]).length, 8);
        const a = f.store.list<typeof f.owner & {
            pending: boolean;
        }>('account').find(a => a.name === 'new')!;
        assert.equal(a.role, 'viewer');
        assert.equal(a.pending, false);
        assert.equal(a.emailVerified, true);
        await assert.rejects(async () => await f.service.complete(raw, { newPassword: pass, code: otp(draft.secret) }));
    }
    finally {
        f.store.close();
    }
});
void test('recovery codes cannot be reused; failed transaction does not burn a valid recovery code', async () => {
    const f = fixture();
    try {
        await assert.rejects(async () => await f.service.action(f.owner, f.session, 'password', { password: pass, proof: 'A'.repeat(32), newPassword: 'short' }));
        const result = await f.service.action(f.owner, f.session, 'recovery', { password: pass, proof: 'A'.repeat(32) });
        assert.equal((result.recoveryCodes as string[]).length, 8);
        await assert.rejects(async () => await f.service.action(f.owner, f.session, 'recovery', { password: pass, proof: 'A'.repeat(32) }));
        const other = { ...f.session, id: 'other', account: 'other-account' };
        f.store.put('session', 'other', other);
        await assert.rejects(async () => await f.service.action(f.owner, f.session, 'revoke-session', { id: sha('other') }));
        assert.ok(f.store.get('session', 'other'));
        assert.ok(!JSON.stringify(await f.service.profile(f.owner, f.session)).includes(f.session.id));
    }
    finally {
        f.store.close();
    }
});
void test('missing mail configuration fails safely without modifying email or consuming proof', async () => {
    const f = fixture(false);
    try {
        await assert.rejects(async () => await f.service.action(f.owner, f.session, 'email', { password: pass, proof: 'A'.repeat(32), email: 'new@example.test' }));
        assert.equal(f.store.get<typeof f.owner>('account', f.owner.id)!.recovery.length, 3);
        await assert.rejects(async () => await f.service.requestReset('owner'));
        assert.equal(f.store.list('mail').length, 0);
    }
    finally {
        f.store.close();
    }
});
void test('outbox retries failures, expires old links and removes sensitive body after acceptance', async () => {
    const f = fixture(), config = { secretId: 'fake', secretKey: 'fake', region: 'ap-guangzhou', from: 'test@example.test', templateId: 1 };
    let calls = 0;
    const worker = mailWorker(f.store, config, async () => { calls++; if (calls === 1)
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
        await sendMail(config, job, (async (_url, init) => { payload = JSON.parse(String(init?.body)); return new Response(JSON.stringify({ Response: { MessageId: 'accepted' } })); }) as typeof fetch);
        assert.ok(payload.Template);
        assert.equal(payload.Simple, undefined);
    }
    finally {
        worker.stop();
        f.store.close();
    }
});
void test('expired and superseded reset links cannot consume a recovery code', async () => {
    const f = fixture();
    try {
        await f.service.requestReset('owner');
        const first = token(f.store, 'JX TOOLS 重置密码');
        await f.service.requestReset('owner');
        await assert.rejects(async () => await f.service.inspect(first));
        const second = token(f.store, 'JX TOOLS 重置密码'), id = sha(second);
        const record = f.store.get<Record<string, unknown>>('security-token', id)!;
        f.store.put('security-token', id, { ...record, expires: Date.now() - 1 });
        await assert.rejects(async () => await f.service.complete(second, { newPassword: pass, proof: 'A'.repeat(32) }));
        assert.equal(f.store.get<typeof f.owner>('account', f.owner.id)!.recovery.length, 3);
    }
    finally {
        f.store.close();
    }
});
void test('legacy database migration and encrypted backup restore preserve accounts and revoke access', () => {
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
        assert.throws(() => wrong.list('account'));
        wrong.close();
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
