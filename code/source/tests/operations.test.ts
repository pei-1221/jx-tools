import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { validateEvents } from '../src/operations/contracts.ts'
import type { UsageEvent } from '../src/operations/contracts.ts'
import { TelemetryClient } from '../src/operations/client.ts'
import { SqliteDocuments, pruneExpired } from '../server/documents.ts'
import { clientAddress } from '../server/client-address.ts'
import type { IncomingMessage } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { backupLocalDatabases } from '../server/local-backup.ts'
import { OperationsStore } from '../server/operations.ts'
import { PersistentAuth, totp } from '../server/persistent-auth.ts'

const event = (): UsageEvent => ({
  id: randomUUID(),
  module: 'attendance',
  operation: 'calculate',
  result: 'success',
  durationMs: 120,
  version: 'V41-ops2',
})

void test('local backup includes both feedback and operational databases and verifies independent snapshots', async () => {
  const folder=await mkdtemp(join(tmpdir(),'jx-ops-backup-'))
  const source=new DatabaseSync(join(folder,'support.sqlite'))
  source.exec('CREATE TABLE test (value TEXT); INSERT INTO test VALUES (\'feedback\')')
  const operations=new SqliteDocuments(join(folder,'support.sqlite.operations'))
  try {
    await operations.set('settings',{kind:'settings',data:{notice:'合成公告'}})
    const target=await backupLocalDatabases(folder)
    const manifest=JSON.parse(await readFile(join(target,'manifest.json'),'utf8')) as {files:{name:string;sha256:string}[]}
    assert.equal(manifest.files.length,2);assert.ok(manifest.files.every(r=>/^[a-f0-9]{64}$/.test(r.sha256)))
    const restored=new SqliteDocuments(join(target,'support.sqlite.operations'))
    try{assert.deepEqual((await restored.get('settings'))?.data,{notice:'合成公告'})}finally{restored.close()}
    const feedback=new DatabaseSync(join(target,'support.sqlite'),{readOnly:true})
    try{assert.equal(feedback.prepare('SELECT value FROM test').get()?.value,'feedback')}finally{feedback.close()}
  }finally{operations.close();source.close();await rm(folder,{recursive:true,force:true})}
})

void test('expired operational records are pruned in bounded batches without deleting feedback or live sessions', async () => {
  const db = new SqliteDocuments(':memory:'),
    now = 1700000000000
  try {
    await db.set('rate:expired', { kind: 'rate', expiresAt: now - 1 })
    await db.set('session:live', { kind: 'session', expiresAt: now + 10000 })
    await db.set('ticket:keep', {
      kind: 'ticket',
      data: { description: 'retain' },
    })
    assert.equal((await pruneExpired(db, now)).deleted, 1)
    assert.equal(await db.get('rate:expired'), undefined)
    assert.ok(await db.get('session:live'))
    assert.ok(await db.get('ticket:keep'))
  } finally {
    db.close()
  }
})

void test('local mode ignores forwarded IP; verified proxy mode requires a valid rightmost client address', () => {
  const request = {
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-original-forwarded-for': '198.51.100.1, 203.0.113.9' },
  } as unknown as IncomingMessage
  assert.equal(clientAddress(request), '127.0.0.1')
  assert.equal(
    clientAddress(request, 'x-original-forwarded-for'),
    '203.0.113.9',
  )
  assert.throws(() => clientAddress(request, 'x-forwarded-for'), /未就绪/)
})

void test('analytics accepts only consented, bounded, allowlisted events without free text', () => {
  assert.equal(validateEvents({ consent: true, events: [event()] }).length, 1)
  for (const value of [false, 'true', undefined])
    assert.throws(() => validateEvents({ consent: value, events: [event()] }))
  for (const patch of [
    { filename: '员工.xlsx' },
    { error: '员工姓名' },
    { durationMs: -1 },
    { module: '__proto__' },
    { result: 'ok' },
    { version: 'secret@example.com' },
  ])
    assert.throws(() =>
      validateEvents({ consent: true, events: [{ ...event(), ...patch }] }),
    )
  assert.throws(() =>
    validateEvents({
      consent: true,
      events: Array.from({ length: 21 }, event),
    }),
  )
})

void test('telemetry never sends before consent or offline and withdraw aborts pending sends', async () => {
  const sent: unknown[] = []
  const client = new TelemetryClient({
    online: () => true,
    send: async (data) => {
      sent.push(data)
    },
  })
  client.record(event())
  await client.flush()
  assert.equal(sent.length, 0)
  client.setConsent(true)
  client.record(event())
  await client.flush()
  assert.equal(sent.length, 1)
  client.record(event())
  client.setConsent(false)
  await client.flush()
  assert.equal(sent.length, 1)
  const offline = new TelemetryClient({
    online: () => false,
    send: async () => {
      throw Error('must not call')
    },
  })
  offline.setConsent(true)
  offline.record(event())
  await offline.flush()
})

void test('document transactions roll back and overlapping revisions cannot overwrite', async () => {
  const db = new SqliteDocuments(':memory:')
  try {
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.set('x', { kind: 'test', value: 1 })
        throw Error('failure')
      }),
    )
    assert.equal(await db.get('x'), undefined)
    const ops = new OperationsStore(db)
    await ops.updateSettings(
      {
        revision: 0,
        notice: '合成公告',
        feedbackEnabled: true,
        telemetryEnabled: true,
      },
      'test',
    )
    await assert.rejects(
      ops.updateSettings(
        {
          revision: 0,
          notice: '',
          feedbackEnabled: true,
          telemetryEnabled: false,
        },
        'test',
      ),
      /变化/,
    )
    assert.equal((await ops.settings()).notice, '合成公告')
  } finally {
    db.close()
  }
})

void test('analytics retries are deduplicated and reports distinguish cancellation from failure', async () => {
  const db = new SqliteDocuments(':memory:'),
    ops = new OperationsStore(db),
    a = event()
  try {
    await ops.ingest(
      validateEvents({
        consent: true,
        events: [
          a,
          { ...event(), result: 'cancelled' },
          { ...event(), result: 'failure' },
        ],
      }),
    )
    await ops.ingest(validateEvents({ consent: true, events: [a] }))
    const report = await ops.usage(7)
    assert.equal(report.total, 3)
    assert.equal(report.rows[0].success, 1)
    assert.equal(report.rows[0].failure, 1)
    assert.equal(report.rows[0].cancelled, 1)
    assert.equal((await ops.incidents()).length, 1)
  } finally {
    db.close()
  }
})

void test('TOTP matches RFC 6238, sessions share storage, OTP replay and revoked session fail', async () => {
  const db = new SqliteDocuments(':memory:')
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
  assert.equal(totp(secret, 59_000, 8), '94287082')
  const a = new PersistentAuth(db),
    b = new PersistentAuth(db),
    now = 1700000000000
  try {
    assert.equal(
      await a.verifySecondFactor(secret, totp(secret, now), now),
      true,
    )
    assert.equal(
      await b.verifySecondFactor(secret, totp(secret, now), now),
      false,
    )
    const session = await a.issue(now)
    assert.equal((await b.read(session.key, now + 1000))?.csrf, session.csrf)
    await b.remove(session.key)
    assert.equal(await a.read(session.key, now + 2000), undefined)
    const results = await Promise.all(
      Array.from({ length: 12 }, () => a.allow('login', 3, 60000, now)),
    )
    assert.equal(results.filter(Boolean).length, 3)
  } finally {
    db.close()
  }
})
