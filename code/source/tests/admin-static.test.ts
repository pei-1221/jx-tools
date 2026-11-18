import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../server/store.ts'
import { createApp } from '../server/app.ts'

void test('same-origin preview serves built assets only and preserves API protection', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jx-static-'))
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'index.html'), '<html>preview</html>')
  writeFileSync(join(dir, 'assets', 'app-abcd.js'), 'export const value = 1')
  writeFileSync(join(dir, '.env'), 'must-not-serve')
  writeFileSync(join(dir, 'assets', 'app.js.map'), 'must-not-serve')
  const store = new Store(':memory:')
  const server = createApp(store, { origin: 'https://preview.example', secure: true, staticRoot: dir })
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('listen failed')
    const base = `http://127.0.0.1:${address.port}`
    const home = await fetch(base + '/')
    assert.equal(home.status, 200)
    assert.equal(await home.text(), '<html>preview</html>')
    assert.equal(home.headers.get('cache-control'), 'no-store')
    const asset = await fetch(base + '/assets/app-abcd.js?version=1')
    assert.match(asset.headers.get('content-type') ?? '', /javascript/)
    assert.equal(await asset.text(), 'export const value = 1')
    const head = await fetch(base + '/', { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(await head.text(), '')
    for (const path of ['/.env', '/server/start.ts', '/assets/app.js.map', '/assets/%2e%2e%2f.env', '/missing', '/api/missing']) {
      const response = await fetch(base + path)
      assert.notEqual(response.status, 200, path)
      assert.doesNotMatch(await response.text(), /must-not-serve|<html>/)
    }
    assert.equal((await fetch(base + '/', { method: 'POST' })).status, 404)
    assert.equal((await fetch(base + '/api/health')).status, 200)
    assert.equal((await fetch(base + '/api/admin/overview')).status, 401)
    assert.equal((await fetch(base + '/api/auth/login', { method: 'POST', headers: { Origin: 'https://wrong.example', 'Content-Type': 'application/json' }, body: '{}' })).status, 403)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
