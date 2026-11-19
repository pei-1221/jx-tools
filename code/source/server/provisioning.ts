import { createServer } from 'node:http'

/** Credential-free first deployment. No database, static files, accounts, or workers. */
export function createProvisioningServer() {
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const live = req.method === 'GET' && req.url === '/api/health'
    res.statusCode = live ? 200 : 503
    res.end(JSON.stringify(live ? { ok: true, ready: false, mode: 'provisioning' } : { error: '后台预览尚未初始化', ready: false }))
  })
  server.requestTimeout = 10000
  server.headersTimeout = 5000
  server.keepAliveTimeout = 5000
  return server
}
