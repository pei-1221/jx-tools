if (process.env.JX_STORAGE === 'cloudbase') throw new Error('此工具仅适用于 SQLite，CloudBase 请使用经验证的云备份与受控恢复流程')
import { Store } from './store.ts'
import { DatabaseSync } from 'node:sqlite'
import { chmodSync, existsSync, copyFileSync } from 'node:fs'
const [action, source, target] = process.argv.slice(2)
if (!['backup','restore'].includes(action) || !source || !target || existsSync(target)) throw new Error('用法: backup.ts backup|restore 源数据库 新目标路径（恢复前停止服务，目标必须不存在）')
const db = new DatabaseSync(source,{readOnly:true})
if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('数据库完整性检查失败')
if (action === 'backup') db.prepare('VACUUM INTO ?').run(target)
else {
  db.close(); copyFileSync(source,target)
  const restored = new Store(target,process.env.JX_DATA_KEY)
  try { restored.list('account'); restored.transaction(/* 恢复副本后清除旧会话、一次性凭据与待发邮件，登记恢复时间。 */ ()=>{ for (const kind of ['session','otp','security-token','email-change','enrollment','mail']) restored.db.prepare('DELETE FROM records WHERE kind=?').run(kind); restored.audit('server','从备份恢复并撤销会话及一次性凭据','database'); restored.put('maintenance','restore',{at:Date.now()}) }) } finally {restored.close()}
}
chmodSync(target,0o600)
if (action === 'backup') db.close()
console.log('完成。请独立保存备份并定期演练恢复。')
