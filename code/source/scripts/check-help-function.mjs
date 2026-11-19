import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import process from 'node:process'
// Fake environment ID; only paths that reject before cloud I/O are exercised.
process.env.HELP_ENV_ID = 'local-interface-check'
process.env.HELP_ADMIN_UIDS = 'trusted-test-admin'
const require = createRequire(import.meta.url)
try {
  const { main } = require('../dist-help-function/index.js')
  const http = await main({ httpMethod: 'POST', action: 'save', uid: 'trusted-test-admin' })
  assert.equal(http.statusCode, 405)
  const forged = await main({ action: 'save', uid: 'trusted-test-admin', role: 'administrator', revision: 0, document: {} })
  assert.equal(forged.ok, false)
  process.stdout.write('Compiled function: HTTP mutations and forged identity rejected.\n')
  process.exit(0)
} catch (error) { process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n'); process.exit(1) }
