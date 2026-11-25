import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { newAccount, password, Store, type Account } from '../server/store.ts'

void test('offline owner recovery revokes records whose key is absent from the payload', /* 以独立数据库验证密钥更新和五类旧凭据的撤销在同一次恢复中生效。 */ () => {
  const directory = mkdtempSync(join(tmpdir(), 'jx-owner-recovery-'))
  const db = join(directory, 'test.sqlite')
  const key = randomBytes(32).toString('hex')
  const newPassword = randomBytes(24).toString('base64url')
  const kinds = ['session', 'security-token', 'email-change', 'enrollment', 'mail']
  const owner = newAccount('owner', 'long-fixture-password', 'owner', [], randomBytes(20).toString('hex'))
  try {
    const initial = new Store(db, key)
    try {
      initial.put('account', owner.id, owner)
      for (const kind of kinds) {
        const id = kind + '-fixture'
        initial.put(kind, id, kind === 'session' || kind === 'mail' ? { id, account: owner.id } : { account: owner.id })
      }
    } finally { initial.close() }

    execFileSync(process.execPath, [fileURLToPath(new URL('../server/recover-owner.ts', import.meta.url))], {
      env: { ...process.env, JX_STORAGE: 'sqlite', JX_DATABASE: db, JX_DATA_KEY: key,
        JX_OWNER_PASSWORD: newPassword, JX_OWNER_TOTP_HEX: randomBytes(20).toString('hex') },
    })

    const restored = new Store(db, key)
    try {
      const account = restored.get<Account>('account', owner.id)!
      assert.equal(account.hash, password(newPassword, account.salt))
      for (const kind of kinds) assert.equal(restored.entries(kind).length, 0, kind)
    } finally { restored.close() }
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
