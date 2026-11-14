import { cloudDocuments } from './documents.ts'
import { pruneExpired } from '../documents.ts'

if (!process.argv.includes('--prune-expired'))
  throw Error('仅支持 --prune-expired，删除已过期的会话、限流及统计记录。')
const db = cloudDocuments(process.env.CLOUDBASE_ENV_ID ?? '')
if ((await db.get('schema'))?.version !== 1) throw Error('云环境尚未初始化。')
let deleted = 0,
  more = true
// Bounded execution suitable for a scheduled server-side job; never touches feedback/reports/audit.
for (let i = 0; i < 200 && more; i++) {
  const result = await pruneExpired(db)
  deleted += result.deleted
  more = result.more
}
process.stdout.write(JSON.stringify({ deleted, more }) + '\n')
db.close()
