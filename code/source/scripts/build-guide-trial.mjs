import { build } from 'vite'
import { fileURLToPath } from 'node:url'
// 只有专门构建的离线验收文件会加载内存服务。
await build({ plugins: [{
  name: 'jx-offline-guide-trial',
  enforce: 'pre',
  /** 仅在离线指南验收构建中替换后台客户端。 */
  resolveId(id, importer) {
    if (id === './client' && importer?.includes('/src/help-admin/')) return fileURLToPath(new URL('./guide-trial-client.mjs', import.meta.url))
    if (id === 'node:crypto' && importer?.endsWith('/src/help-admin/server/service.ts')) return '\0jx-trial-uuid'
  },
  /** 为离线验收提供浏览器可用的标识生成器。 */
  load(id) {
    if (id === '\0jx-trial-uuid') return 'export const randomUUID = () => crypto.randomUUID()'
  },
}], build: { outDir: 'test-results/guide-trial' } })
