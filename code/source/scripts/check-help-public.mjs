import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import process from 'node:process'

// Read-only cloud preview check. Never logs signed URLs, credentials or document contents.
let phase = 'configuration'
process.on('uncaughtException', /* 只记录失败阶段，避免异常正文泄露签名地址。 */ () => {
  // A fetch error can contain a signed URL. Report only the failing stage.
  process.stderr.write(`Public help verification failed during ${phase}; no sensitive request details recorded.\n`)
  process.exit(1)
})
const endpoint = new URL(process.env.JX_HELP_CHECK_URL ?? '')
const origin = process.env.JX_HELP_CHECK_ORIGIN
if (endpoint.protocol !== 'https:' || !origin) throw Error('Set the HTTPS preview endpoint and expected origin')
/** 请求设置超时且拒绝自动跳转，防止静默换源。 */
const request = (url, options = {}) => globalThis.fetch(url, { redirect: 'error', signal: globalThis.AbortSignal.timeout(15000), ...options })
phase = 'published document read'
const response = await request(endpoint, { headers: { Origin: origin } })
assert.equal(response.status, 200, 'Published help must be available')
assert.equal(response.headers.get('access-control-allow-origin'), origin)
assert.ok(response.headers.get('cache-control')?.split(',').map(/* 解析响应头前去除条目两端空白。 */ x => x.trim()).includes('no-store'))
const data = await response.json()
assert.match(data.version, /^[a-f0-9-]{36}$/)
assert.ok(data.document.categories.length > 0)
assert.ok(data.document.articles.length > 0)
assert.equal(data.document.schema, 1)
const privateFields = ['draft', 'revision', 'createdBy', 'publishedBy', 'fileId']
for (const field of privateFields) assert.equal(Object.hasOwn(data, field), false)
const images = Object.values(data.images)
assert.ok(images.length > 0, 'At least one uploaded image is required for this verification')
const checks = []
for (const value of images) {
  phase = 'signed image read'
  const url = new URL(value)
  assert.equal(url.protocol, 'https:')
  assert.match(url.hostname, /\.(?:tcb\.qcloud\.la|tencentcos\.cn|myqcloud\.com)$/)
  const signed = await request(url)
  assert.equal(signed.status, 200, 'Signed image should be readable')
  const bytes = new Uint8Array(await signed.arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  const unsigned = new URL(url); unsigned.search = ''; unsigned.hash = ''
  phase = 'unsigned image rejection'
  const denied = await request(unsigned)
  assert.ok([401, 403].includes(denied.status), 'Removing the signature must deny image access')
  const range = url.searchParams.get('q-sign-time') ?? url.searchParams.get('q-key-time')
  const times = range?.split(';').map(Number)
  const signatureLifetimeSeconds = times?.length === 2 && times.every(Number.isFinite) ? times[1] - times[0] : null
  checks.push({ signedStatus: signed.status, unsignedStatus: denied.status, bytes: bytes.length, signatureLifetimeSeconds })
}
phase = 'HTTP write rejection'
const write = await request(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'save', uid: 'forged', role: 'administrator' }) })
assert.equal(write.status, 405)
const result = { checkedAt: new Date().toISOString(), version: data.version, categories: data.document.categories.length,
  documentSha256: createHash('sha256').update(JSON.stringify(data.document)).digest('hex'),
  articles: data.document.articles.length, steps: data.document.articles.reduce(/* 统计公开帮助正文包含的操作步骤数。 */ (n, a) => n + a.steps.length, 0),
  readStatus: response.status, writeStatus: write.status, corsMatched: true, images: checks }
phase = 'evidence output'
await fs.writeFile(new URL('../../../evidence-help-admin/cloud-public-results.json', import.meta.url), JSON.stringify(result, null, 2) + '\n')
process.stdout.write(JSON.stringify(result, null, 2) + '\n')
