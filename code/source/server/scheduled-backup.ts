if (process.env.JX_STORAGE === 'cloudbase') throw new Error('此工具仅适用于 SQLite，CloudBase 请使用经验证的云备份与受控恢复流程')
import { mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Store } from './store.ts'
const source=process.env.JX_DATABASE,folder=process.env.JX_BACKUP_DIR,key=process.env.JX_DATA_KEY
if(!source||!folder||!key)throw new Error('请配置数据库、备份目录和独立保存的数据密钥')
const root=resolve(folder);mkdirSync(root,{recursive:true,mode:0o700})
const store=new Store(source,key)
try {
 store.list('account')
 const now=new Date(),tag=now.toISOString().replace(/[:.]/g,'-')
 for(const type of now.getUTCDay()===0?['daily','weekly']:['daily']) {
  const target=join(root,`jx-${type}-${tag}.sqlite`)
  execFileSync(process.execPath,[fileURLToPath(new URL('./backup.ts',import.meta.url)),'backup',resolve(source),target],{stdio:'pipe'})
  // Rotate only managed filenames after a successful new consistent snapshot.
  const files=readdirSync(root).filter(/* 按当前周期的受管文件名筛选备份，供保留份数轮转。 */ f=>new RegExp('^jx-'+type+'-\\d{4}-[0-9TZ-]+\\.sqlite$').test(f)).sort().reverse()
  for(const f of files.slice(type==='daily'?7:4))unlinkSync(join(root,f))
  if(type==='daily')store.put('maintenance','backup',{at:Date.now(),size:statSync(target).size,integrity:true,offsiteVerified:false})
 }
 store.audit('server','一致性备份成功','backup')
} catch(error) {store.audit('server','备份失败','backup');throw error} finally {store.close()}
