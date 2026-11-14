import test from 'node:test'
import { request as httpRequest } from 'node:http'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  passwordHash,
  passwordMatches,
  Sessions,
  RateLimit,
  token,
} from '../server/auth.ts'
import { createSupportServer } from '../server/app.ts'
import { totp } from '../server/persistent-auth.ts'
import { releaseVersion } from '../src/operations/contracts.ts'
import { SupportStore } from '../server/store.ts'
import {
  validateFeedback,
  validateReport,
  reportPreviewRows,
  validateUpdate,
} from '../src/admin/contracts.ts'
import type {
  FeedbackInput,
  Ticket,
  TicketDetail,
} from '../src/admin/contracts.ts'

function sample(): FeedbackInput {
  return {
    requestId: randomUUID(),
    receiptKey: token(),
    consent: true,
    module: 'attendance',
    category: 'calculation',
    title: '应出勤核对',
    description: '合成验收反馈',
    steps: '打开工时表',
    expected: '168小时',
    actual: '168小时',
    contact: '私有联系方式',
    version: 'test',
    environment: 'test',
    report: {
      name: '合成表.xlsx',
      sheets: [
        {
          name: '工时',
          rows: [
            ['标题', '数值'],
            ['=1+1', -12],
            ['<script>alert(1)</script>', true],
          ],
        },
      ],
    },
  }
}

void test('ragged report ranges are budgeted as rectangles and preview keeps every column', () => {
  const rows = [['标题'], ['数值', 3, false]]
  assert.deepEqual(reportPreviewRows(rows), [
    ['标题', null, null],
    ['数值', 3, false],
  ])
  assert.equal(rows[0].length, 1)
  assert.throws(
    () =>
      validateReport({
        name: '稀疏范围',
        sheets: [
          {
            name: 'A',
            rows: [
              Array(256).fill(0),
              ...Array.from({ length: 999 }, () => []),
            ],
          },
        ],
      }),
    /10万/,
  )
  assert.throws(
    () =>
      validateReport({ name: '非法名称', sheets: [{ name: 'A/B', rows: [] }] }),
    /不能导出/,
  )
})

void test('store survives reopening with report, revisions and private notes intact', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'jx-admin-reopen-')),
    file = join(folder, 'support.sqlite')
  const first = new SupportStore(file),
    input = sample(),
    result = first.submit(input)
  first.update(result.id, update(), 'admin')
  first.close()
  const reopened = new SupportStore(file)
  try {
    const detail = reopened.detail(result.id, 'test')
    assert.equal(detail.ticket.revision, 1)
    assert.deepEqual(detail.report, input.report)
    assert.equal(detail.notes.length, 1)
  } finally {
    reopened.close()
    await rm(folder, { recursive: true, force: true })
  }
})
const update = (revision = 0) =>
  validateUpdate({
    revision,
    status: 'progress',
    priority: 'high',
    owner: '管理员',
    tags: '计算',
    reply: '应出勤以规则为准。',
    note: '内部核对细节',
  })

void test('feedback validation requires explicit consent and preserves literal report values', () => {
  const input = sample()
  assert.deepEqual(validateFeedback(input), input)
  for (const consent of [false, 'true', 1, null])
    assert.throws(() => validateFeedback({ ...input, consent }))
  assert.throws(() => validateFeedback({ ...input, module: '__proto__' }))
  assert.throws(() => validateFeedback({ ...input, title: 'x\0y' }))
  assert.throws(() => validateUpdate({ ...update(), revision: '0' }))
})

void test('report cell budget accepts exact limit and refuses over-limit without truncation', () => {
  const rows = Array.from({ length: 1000 }, () =>
    Array.from({ length: 100 }, () => 0),
  )
  const report = { name: '边界', sheets: [{ name: 'A', rows }] }
  assert.equal(validateReport(report).sheets[0].rows.length, 1000)
  rows.push([1])
  assert.throws(() => validateReport(report), /10万/)
  assert.equal(rows.length, 1001)
  assert.throws(
    () =>
      validateReport({
        name: '宽表',
        sheets: [{ name: 'A', rows: [Array(257).fill(0)] }],
      }),
    /列数/,
  )
  assert.throws(
    () =>
      validateReport({
        name: '多表',
        sheets: Array.from({ length: 14 }, (_, i) => ({
          name: String(i),
          rows: [],
        })),
      }),
    /13/,
  )
  assert.throws(
    () =>
      validateReport({
        name: '文本',
        sheets: [{ name: 'A', rows: [['a'.repeat(32768)]] }],
      }),
    /单元格/,
  )
  assert.throws(
    () =>
      validateReport({
        name: '体积',
        sheets: [{ name: 'A', rows: [Array(100).fill('中'.repeat(32767))] }],
      }),
    /3 MiB/,
  )
  assert.throws(
    () =>
      validateReport({
        name: '类型',
        sheets: [{ name: 'A', rows: [[{ f: '1+1' }]] }],
      }),
    /单元格/,
  )
})

void test('admin password hashes use random salts and reject invalid credentials', async () => {
  const password = token(),
    a = await passwordHash(password),
    b = await passwordHash(password)
  assert.notEqual(a, b)
  assert.equal(await passwordMatches(password, a), true)
  assert.equal(await passwordMatches('wrong', a), false)
  assert.equal(await passwordMatches({ password }, a), false)
  assert.equal(await passwordMatches(password, 'invalid'), false)
  await assert.rejects(passwordHash('short'))
})

void test('sessions expire on inactivity and absolute lifetime; logout revokes tokens', () => {
  const sessions = new Sessions(),
    first = sessions.issue(0)
  assert.ok(sessions.read(first.key, 1000))
  assert.equal(sessions.read(first.key, 31 * 60_000), undefined)
  const second = sessions.issue(0)
  for (let now = 0; now <= 8 * 3600_000; now += 20 * 60_000)
    assert.ok(sessions.read(second.key, now))
  assert.equal(sessions.read(second.key, 8 * 3600_000 + 1), undefined)
  const third = sessions.issue()
  sessions.remove(third.key)
  assert.equal(sessions.read(third.key), undefined)
  const limits = new RateLimit()
  assert.equal(limits.allow('key', 1, 1000, 0), true)
  assert.equal(limits.allow('key', 1, 1000, 1), false)
  assert.equal(limits.allow('key', 1, 1000, 1000), true)
})

void test('store retries are idempotent, public receipts exclude private content, conflicts preserve latest', () => {
  const store = new SupportStore(':memory:')
  try {
    const input = sample(),
      result = store.submit(input)
    assert.deepEqual(store.submit(input), result)
    assert.throws(
      () => store.submit({ ...input, title: 'changed' }),
      /内容已变化/,
    )
    assert.equal(store.list(new URLSearchParams('page=1.2')).total, 1)
    assert.equal(store.list(new URLSearchParams('q=%27%20OR%201%3D1')).total, 0)
    assert.throws(() => store.lookup(result.id, 'wrong'), /无效/)
    const saved = store.update(result.id, update(), 'admin')
    assert.equal(saved.revision, 1)
    assert.throws(
      () =>
        store.update(result.id, { ...update(), reply: 'overwrite' }, 'other'),
      /其他页面/,
    )
    const receipt = JSON.stringify(store.lookup(result.id, input.receiptKey))
    assert.ok(receipt.includes('应出勤以规则'))
    assert.ok(
      !receipt.includes(input.contact) &&
        !receipt.includes('内部核对细节') &&
        !receipt.includes('report'),
    )
    const detail = store.detail(result.id, 'admin')
    assert.equal(detail.notes.length, 1)
    assert.equal(detail.ticket.reply, saved.reply)
    assert.throws(() => store.removeReport(result.id, 0, 'admin'), /反馈已变化/)
    store.removeReport(result.id, 1, 'admin')
    assert.equal(store.detail(result.id, 'admin').report, undefined)
    assert.equal(store.detail(result.id, 'admin').notes.length, 1)
  } finally {
    store.close()
  }
})

void test('failed transaction rolls back ticket edits and preserves previous data on disk', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'jx-admin-rollback-')),
    file = join(folder, 'support.sqlite')
  const store = new SupportStore(file),
    injector = new DatabaseSync(file)
  try {
    const input = sample(),
      result = store.submit(input)
    injector.exec(
      "CREATE TRIGGER fail_notes BEFORE INSERT ON notes BEGIN SELECT RAISE(FAIL,'simulated disk failure'); END",
    )
    assert.throws(() => store.update(result.id, update(), 'admin'), /simulated/)
    const detail = store.detail(result.id, 'admin')
    assert.equal(detail.ticket.revision, 0)
    assert.equal(detail.ticket.status, 'new')
    assert.equal(detail.notes.length, 0)
    assert.deepEqual(detail.report, input.report)
  } finally {
    injector.close()
    store.close()
    await rm(folder, { recursive: true, force: true })
  }
})

async function service(otpSecret?: string) {
  const folder = await mkdtemp(join(tmpdir(), 'jx-admin-api-')),
    password = token()
  await writeFile(join(folder, 'index.html'), '<h1>JX test</h1>')
  const { server, store } = createSupportServer({
    origin: 'http://127.0.0.1',
    adminUser: 'admin',
    passwordHash: await passwordHash(password),
    otpSecret,
    dbPath: join(folder, 'support.sqlite'),
    distPath: folder,
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  let cookie = '',
    csrf = ''
  const request = (
    path: string,
    method = 'GET',
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    new Promise<Response>((resolve, reject) => {
      const req = httpRequest(
        `http://127.0.0.1:${address.port}${path}`,
        {
          method,
          headers: {
            Host: '127.0.0.1',
            Origin: 'http://127.0.0.1',
            'Content-Type': 'application/json',
            Cookie: cookie,
            'X-CSRF-Token': csrf,
            ...headers,
          },
        },
        (response) => {
          const chunks: Buffer[] = []
          response.on('data', (chunk: Buffer) => chunks.push(chunk))
          response.on('error', reject)
          response.on('end', () => {
            const resultHeaders = new Headers()
            for (const [key, value] of Object.entries(response.headers))
              if (value !== undefined)
                resultHeaders.set(
                  key,
                  Array.isArray(value) ? value.join(', ') : value,
                )
            resolve(
              new Response(Buffer.concat(chunks), {
                status: response.statusCode,
                headers: resultHeaders,
              }),
            )
          })
        },
      )
      req.on('error', reject)
      const encoded = body === undefined ? undefined : JSON.stringify(body)
      if (encoded !== undefined)
        req.setHeader('Content-Length', Buffer.byteLength(encoded))
      req.end(encoded)
    })
  return {
    store,
    request,
    password,
    async login() {
      const res = await request('/api/admin/login', 'POST', {
        user: 'admin',
        password,
      })
      assert.equal(res.status, 200)
      cookie = res.headers.get('set-cookie')!.split(';')[0]
      csrf = ((await res.json()) as { csrf: string }).csrf
      return res
    },
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
      await rm(folder, { recursive: true, force: true })
    },
  }
}

void test('operations endpoints require consent, admin authorization and CSRF; switches and revisions are durable', async () => {
  const s = await service()
  const event = {
    id: randomUUID(),
    module: 'attendance',
    operation: 'import',
    result: 'failure',
    durationMs: 321,
    version: releaseVersion,
  }
  try {
    assert.equal(
      (
        await s.request('/api/usage', 'POST', {
          consent: false,
          events: [event],
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await s.request('/api/usage', 'POST', {
          consent: true,
          events: [{ ...event, error: '员工信息' }],
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await s.request('/api/usage', 'POST', {
          consent: true,
          events: [event],
        })
      ).status,
      200,
    )
    assert.equal(
      (
        await s.request('/api/usage', 'POST', {
          consent: true,
          events: [event],
        })
      ).status,
      200,
    )
    assert.equal((await s.request('/api/admin/usage')).status, 401)
    await s.login()
    const usage = (await (
      await s.request('/api/admin/usage?days=7')
    ).json()) as { total: number }
    assert.equal(usage.total, 1)
    const settings = {
      revision: 0,
      notice: '合成公告',
      feedbackEnabled: false,
      telemetryEnabled: false,
    }
    assert.equal(
      (
        await s.request('/api/admin/operations', 'PATCH', settings, {
          'X-CSRF-Token': 'wrong',
        })
      ).status,
      403,
    )
    assert.equal(
      (await s.request('/api/admin/operations', 'PATCH', settings)).status,
      200,
    )
    assert.equal(
      (await s.request('/api/admin/operations', 'PATCH', settings)).status,
      409,
    )
    assert.equal(
      (await s.request('/api/feedback', 'POST', sample())).status,
      503,
    )
    assert.equal(
      (
        await s.request('/api/usage', 'POST', {
          consent: true,
          events: [{ ...event, id: randomUUID() }],
        })
      ).status,
      200,
    )
    assert.equal(
      (
        (await (await s.request('/api/admin/usage')).json()) as {
          total: number
        }
      ).total,
      1,
    )
    const incidents = (await (
      await s.request('/api/admin/incidents')
    ).json()) as { rows: { id: string; revision: number }[] }
    const row = incidents.rows[0],
      path = '/api/admin/incidents/' + encodeURIComponent(row.id)
    assert.equal(
      (
        await s.request(path, 'PATCH', {
          revision: row.revision,
          status: 'resolved',
          note: '已核对',
        })
      ).status,
      200,
    )
    assert.equal(
      (
        await s.request(path, 'PATCH', {
          revision: row.revision,
          status: 'open',
          note: '',
        })
      ).status,
      409,
    )
  } finally {
    await s.close()
  }
})

void test('password alone cannot bypass enabled second factor and a consumed code cannot log in again', async () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    s = await service(secret)
  try {
    const input = { user: 'admin', password: s.password }
    assert.equal(
      (await s.request('/api/admin/login', 'POST', input)).status,
      401,
    )
    const otp = totp(secret)
    assert.equal(
      (await s.request('/api/admin/login', 'POST', { ...input, otp })).status,
      200,
    )
    assert.equal(
      (await s.request('/api/admin/login', 'POST', { ...input, otp })).status,
      401,
    )
  } finally {
    await s.close()
  }
})

void test('HTTP authorization, origin, CSRF and static allowlist protect admin data', async () => {
  const s = await service()
  try {
    assert.equal((await s.request('/api/admin/tickets')).status, 401)
    assert.equal(
      (
        await s.request('/api/support/config', 'GET', undefined, {
          Host: 'evil.test',
        })
      ).status,
      403,
    )
    assert.equal(
      (
        await s.request('/api/feedback', 'POST', sample(), {
          Origin: 'https://evil.test',
        })
      ).status,
      403,
    )
    assert.equal(
      (
        await s.request('/api/admin/login', 'POST', {
          user: 'admin',
          password: 'wrong',
        })
      ).status,
      401,
    )
    const logged = await s.login()
    assert.match(logged.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict/)
    assert.equal(
      (
        await s.request('/api/admin/logout', 'POST', undefined, {
          'X-CSRF-Token': 'wrong',
        })
      ).status,
      403,
    )
    for (const path of [
      '/user-data/admin-config.json',
      '/server/auth.ts',
      '/support.sqlite',
      '/assets/../../user-data/admin-config.json',
    ])
      assert.equal((await s.request(path)).status, 404)
    assert.equal((await s.request('/')).status, 200)
    const system = await s.request('/api/admin/system')
    assert.ok(!(await system.text()).includes(s.password))
    assert.match(
      system.headers.get('content-security-policy')!,
      /frame-ancestors 'none'/,
    )
    assert.equal((await s.request('/api/admin/logout', 'POST')).status, 200)
    assert.equal((await s.request('/api/admin/tickets')).status, 401)
  } finally {
    await s.close()
  }
})

void test('HTTP feedback to admin reply and export roundtrip; revision conflict rejects stale writes', async () => {
  const s = await service()
  try {
    const input = sample()
    assert.equal(
      (await s.request('/api/feedback', 'POST', { ...input, consent: false }))
        .status,
      400,
    )
    const submitted = await s.request('/api/feedback', 'POST', input)
    assert.equal(submitted.status, 201)
    const { id } = (await submitted.json()) as { id: string }
    const retry = await s.request('/api/feedback', 'POST', input)
    assert.deepEqual(await retry.json(), { id })
    assert.equal(
      (await s.request('/api/feedback/lookup', 'POST', { id, key: 'wrong' }))
        .status,
      404,
    )
    assert.equal(
      (await s.request(`/api/admin/tickets/${id}/export`, 'POST')).status,
      401,
    )
    await s.login()
    const listed = await s.request(
      '/api/admin/tickets?module=attendance&report=yes',
    )
    assert.equal(((await listed.json()) as { total: number }).total, 1)
    const saved = await s.request(`/api/admin/tickets/${id}`, 'PATCH', update())
    assert.equal(((await saved.json()) as Ticket).revision, 1)
    assert.equal(
      (await s.request(`/api/admin/tickets/${id}`, 'PATCH', update())).status,
      409,
    )
    const exported = await s.request(`/api/admin/tickets/${id}/export`, 'POST')
    const detail = (await exported.json()) as TicketDetail
    assert.deepEqual(detail.report, input.report)
    assert.equal(detail.notes.length, 1)
    const lookup = await s.request('/api/feedback/lookup', 'POST', {
      id,
      key: input.receiptKey,
    })
    const text = await lookup.text()
    assert.match(text, /应出勤以规则/)
    assert.ok(!text.includes(input.contact))
    assert.equal(
      (
        await s.request(`/api/admin/tickets/${id}/report`, 'DELETE', {
          revision: 1,
          confirm: null,
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await s.request(`/api/admin/tickets/${id}/report`, 'DELETE', {
          revision: 1,
          confirm: id,
        })
      ).status,
      200,
    )
    assert.equal(s.store.detail(id, 'test').ticket.hasReport, false)
    assert.ok(s.store.auditList(id).some((a) => a.action === '导出反馈'))
    assert.ok(s.store.auditList(id).some((a) => a.action === '删除报表附件'))
  } finally {
    await s.close()
  }
})
