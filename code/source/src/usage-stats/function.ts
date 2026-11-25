/**
 * 保留旧网关的禁用响应。函数没有数据库依赖，任何请求都无法写入统计或查询历史记录。
 */
export function main(event: { httpMethod?: string } = {}) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  const method = event?.httpMethod
  if (method === 'GET') return Promise.resolve({ statusCode: 200, headers, body: JSON.stringify({ online: false }) })
  if (method === 'POST') return Promise.resolve({ statusCode: 200, headers, body: JSON.stringify({ accepted: false }) })
  return Promise.resolve({ statusCode: 410, headers, body: JSON.stringify({ error: '统计服务已停用' }) })
}
