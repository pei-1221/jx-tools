// Disposable synthetic acceptance service. Not copied into the production image.
import process from 'node:process'
import { randomUUID } from 'node:crypto'
import { Store, newAccount, modules } from '../server/store.ts'
import { createApp } from '../server/app.ts'
if (process.env.NODE_ENV === 'production' || !process.argv.includes('--synthetic-only')) throw Error('Explicit --synthetic-only required; never use in production')
const store = new Store(':memory:')
const owner = newAccount('release-owner', 'synthetic-review-only-2026', 'owner', [...modules], '1234567890123456789012345678901234567890')
store.put('account', owner.id, owner)
const id = randomUUID()
store.put('feedback', id, { id, module: 'attendance', stage: 'import', version: '0.41.0', description: '合成验收：希望确认导入月份', contact: '', status: '待处理', note: '', revision: 0, at: new Date().toISOString() })
const server = createApp(store, { origin: 'http://127.0.0.1:5192', secure: false })
server.listen(8787, '127.0.0.1', /* 本机开始监听后说明测试接口只使用内存数据。 */ () => process.stdout.write('Synthetic admin API listening on 127.0.0.1:8787; all records are in memory.\n'))
process.on('SIGTERM', /* 退出前断开测试连接，停止接受新请求。 */ () => { server.closeAllConnections(); server.close(/* 监听器关闭后再释放内存存储。 */ () => store.close()) })
