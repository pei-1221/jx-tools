if (process.env.JX_STORAGE === 'cloudbase') throw new Error('此工具仅适用于 SQLite，CloudBase 请使用经验证的云备份与受控恢复流程')
import { Store, newAccount, type Account } from './store.ts'
if(!/^[a-f0-9]{64}$/i.test(process.env.JX_DATA_KEY ?? '')) throw new Error('必须提供现有数据库的 JX_DATA_KEY')
const store=new Store(process.env.JX_DATABASE ?? './runtime/admin.sqlite',process.env.JX_DATA_KEY)
try {
  const owner=store.list<Account>('account').find(/* 选出需要通过离线工具恢复的主管理员账号。 */ a=>a.role==='owner')
  if (!owner) throw new Error('不存在主管理员，请执行初始化')
  const replacement=newAccount(owner.name,process.env.JX_OWNER_PASSWORD ?? '', 'owner',owner.modules,process.env.JX_OWNER_TOTP_HEX ?? '')
  store.transaction(/* 替换主管理员凭据并撤销旧凭据与会话，在同一事务记录恢复。 */ ()=>{
    store.put('account',owner.id,{...owner,...replacement,id:owner.id,recovery:[],pending:false})
    // 安全令牌与绑定草稿的主键只在存储索引中，不能从业务内容中读取。
    for (const kind of ['session', 'security-token', 'email-change', 'enrollment', 'mail']) {
      for (const { id } of store.entries(kind)) store.delete(kind, id)
    }
    store.audit('server','主管理员凭据恢复并撤销全部会话',owner.name)
  })
  console.log('主管理员凭据已更新，所有会话已撤销。请清除初始化环境变量。')
} finally {store.close()}
