import test from 'node:test'
import assert from 'node:assert/strict'
import { createProvisioningServer } from '../server/provisioning.ts'

void test('provisioning exposes only liveness, never readiness or application routes', /* 待初始化服务仅提供存活状态，业务入口保持关闭。 */ async () => {
  const server = createProvisioningServer()
  try {
    await new Promise<void>(/* 等临时服务成功监听本机随机端口后才发送请求。 */ resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('listen failed')
    const base = `http://127.0.0.1:${address.port}`
    const live = await fetch(base + '/api/health')
    assert.equal(live.status, 200)
    assert.deepEqual(await live.json(), { ok: true, ready: false, mode: 'provisioning' })
    for (const [path, method] of [['/', 'GET'], ['/api/admin/overview', 'GET'], ['/api/auth/login', 'POST'], ['/api/public/feedback', 'POST'], ['/api/ready', 'GET'], ['/api/health', 'POST']]) {
      const response = await fetch(base + path, { method })
      assert.equal(response.status, 503, method + ' ' + path)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await response.json(), { error: '后台预览尚未初始化', ready: false })
    }
  } finally {
    server.closeAllConnections()
    await new Promise<void>(/* 等待服务关闭完成后继续清理测试资源。 */ resolve => server.close(/* 关闭回调触发后解除等待。 */ () => resolve()))
  }
})
