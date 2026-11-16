import { Store, newAccount, type Account } from './store.ts'
const store=new Store(process.env.JX_DATABASE ?? './runtime/admin.sqlite')
try {
  const owner=store.list<Account>('account').find(a=>a.role==='owner')
  if (!owner) throw new Error('不存在主管理员，请执行初始化')
  const replacement=newAccount(owner.name,process.env.JX_OWNER_PASSWORD ?? '', 'owner',owner.modules,process.env.JX_OWNER_TOTP_HEX ?? '')
  store.transaction(()=>{
    store.put('account',owner.id,{...replacement,id:owner.id})
    for(const s of store.list<{id:string}>('session')) store.delete('session',s.id)
    store.audit('server','主管理员凭据恢复并撤销全部会话',owner.name)
  })
  console.log('主管理员凭据已更新，所有会话已撤销。请清除初始化环境变量。')
} finally {store.close()}
