import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Store } from '../server/store.ts'
import { recordStore } from '../server/record-store.ts'
import type { Balance, PaidModule } from '../server/user-account/member-catalog.ts'
import { memberAction, grantPaidOrder } from '../server/user-account/membership.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { groupedReports, cleaningTemplate, applyCleaningTemplate } from '../src/membership/reuse-data.ts'
import type { DataVersion } from '../src/domain/project.ts'
import type { Query } from '../src/cleaning/table-query.ts'

const day = 86_400_000
const start = Date.parse('2027-01-31T18:00:00+08:00')

/** 每个用例使用独立账号库，所有任务通过与账号服务相同的事务入口执行。 */
function setupMembership(t: TestContext) {
  const db = new Store(':memory:')
  t.after(() => db.close())
  const store = recordStore(db)
  const balance = async (owner = 'a') => await memberAction(store, owner, start, 'membership') as Balance
  const act = (action: string, module: PaidModule, key: string, time = start, owner = 'a') =>
    store.transaction(() => memberAction(store, owner, time, action, module, key.repeat(64)))
  return { store, balance, act }
}

void test('新账号每模块独立试用一次；取消释放，同笔并发领取只扣一次', async t => {
  const { act, balance } = setupMembership(t)
  await act('member-start', 'cleaning', '1')
  await assert.rejects(act('member-start', 'attendance', '2'))
  await act('member-cancel', 'cleaning', '1')
  await act('member-start', 'attendance', '2')
  const claims = await Promise.all([act('member-claim', 'attendance', '2'), act('member-claim', 'attendance', '2')])
  assert.deepEqual(claims, [{ settled: true, source: 'trial' }, { settled: true, source: 'trial' }])
  await assert.rejects(act('member-start', 'attendance', '3'))
  assert.deepEqual((await balance()).trial, { attendance: 0, cleaning: 1, statistics: 1 })
  assert.deepEqual((await balance('b')).trial, { attendance: 1, cleaning: 1, statistics: 1 })
})

void test('两种单模块月卡各自开通30天；多任务不扣试用或旧次包', async t => {
  const { store, balance, act } = setupMembership(t)
  await store.put('member-wallet', 'a', { memberUntil: 0, trial: { attendance: 1, cleaning: 0 }, packs: { attendance: 2, cleaning: 0 } })
  const attendance = { owner: 'a', product: 'attendance-month', cents: 1990 } as const
  await Promise.all([grantPaidOrder(store, 'same', attendance, start), grantPaidOrder(store, 'same', attendance, start)])
  const wallet = await balance()
  assert.equal(wallet.memberUntil, 0)
  assert.deepEqual(wallet.moduleUntil, { attendance: start + 30 * day, cleaning: 0, statistics: 0 })
  assert.equal(new Date(wallet.moduleUntil.attendance).toISOString(), '2027-03-02T10:00:00.000Z')
  for (const task of ['1', '2', '3', '4']) {
    assert.deepEqual(await act('member-start', 'attendance', task), { settled: false, source: 'member' })
    assert.deepEqual(await act('member-claim', 'attendance', task), { settled: true, source: 'member' })
  }
  await assert.rejects(act('member-start', 'cleaning', '5'))
  assert.deepEqual((await balance()).trial, { attendance: 1, cleaning: 0, statistics: 1 })
  assert.deepEqual((await balance()).packs, { attendance: 2, cleaning: 0, statistics: 0 })
  await grantPaidOrder(store, 'clean', { ...attendance, product: 'cleaning-month' }, start + day)
  assert.deepEqual((await balance()).moduleUntil, { attendance: start + 30 * day, cleaning: start + 31 * day, statistics: 0 })
  assert.deepEqual(await act('member-start', 'cleaning', '5', start + day), { settled: false, source: 'member' })
  await assert.rejects(grantPaidOrder(store, 'same', { ...attendance, owner: 'b' }, start))
  await assert.rejects(grantPaidOrder(store, 'same', { ...attendance, product: 'cleaning-month' }, start))
  await assert.rejects(grantPaidOrder(store, 'wrong-price', { ...attendance, cents: 1989 }, start))
  assert.deepEqual((await balance('b')).moduleUntil, { attendance: 0, cleaning: 0, statistics: 0 })
})

void test('同范围提前续卡顺延、过期后新购从实付时间起算；全站与单模块期限独立', async t => {
  const { store, balance, act } = setupMembership(t)
  const single = { owner: 'a', product: 'attendance-month', cents: 1990 } as const
  await grantPaidOrder(store, 'a1', single, start)
  await grantPaidOrder(store, 'a2', single, start + 3 * day)
  assert.equal((await balance()).moduleUntil.attendance, start + 60 * day)
  await grantPaidOrder(store, 'all1', { owner: 'a', product: 'month', cents: 4900 }, start + day)
  assert.equal((await balance()).memberUntil, start + 31 * day)
  for (const module of ['cleaning', 'attendance', 'statistics'] as const) {
    await act('member-start', module, 'a', start + 2 * day)
    assert.deepEqual(await act('member-claim', module, 'a', start + 2 * day), { settled: true, source: 'member' })
  }
  await grantPaidOrder(store, 'all2', { owner: 'a', product: 'quarter', cents: 9900 }, start + 2 * day)
  assert.equal((await balance()).memberUntil, start + 121 * day)
  assert.deepEqual((await balance()).moduleUntil, { attendance: start + 60 * day, cleaning: 0, statistics: 0 })
  await grantPaidOrder(store, 'a3', single, start + 70 * day)
  assert.equal((await balance()).moduleUntil.attendance, start + 100 * day)
  assert.equal((await balance()).memberUntil, start + 121 * day)
  const end = start + 121 * day
  await act('member-start', 'attendance', 'b', end - 1)
  assert.deepEqual(await act('member-claim', 'attendance', 'b', end - 1), { settled: true, source: 'member' })
  assert.deepEqual(await act('member-start', 'attendance', 'c', end), { settled: false, source: 'trial' })
})

void test('跨版本保留已有到期时间、试用和次包；历史订单重放不补发，新购次包拒绝', async t => {
  const { store, balance, act } = setupMembership(t)
  const end = start + 7 * day
  const before = { memberUntil: end, trial: { attendance: 0, cleaning: 1 }, packs: { attendance: 2, cleaning: 3 } }
  await store.put('member-wallet', 'a', before)
  const historical = { owner: 'a', product: 'attendance-pack', cents: 1990 } as const
  await store.put('member-grant', 'legacy', historical)
  await grantPaidOrder(store, 'legacy', historical, start)
  await assert.rejects(grantPaidOrder(store, 'legacy', { ...historical, owner: 'b' }, start))
  await assert.rejects(grantPaidOrder(store, 'new-pack', historical, start))
  const wallet = await balance()
  assert.equal(wallet.memberUntil, end)
  assert.deepEqual(wallet.moduleUntil, { attendance: 0, cleaning: 0, statistics: 0 })
  assert.deepEqual(wallet.trial, {...before.trial, statistics: 1})
  assert.deepEqual(wallet.packs, {...before.packs, statistics: 0})
  await act('member-start', 'attendance', '7', end - 1)
  assert.deepEqual(await act('member-claim', 'attendance', '7', end - 1), { settled: true, source: 'member' })
  await act('member-start', 'attendance', '8', end)
  assert.deepEqual(await act('member-claim', 'attendance', '8', end), { settled: true, source: 'pack' })
  assert.deepEqual((await balance()).packs, { attendance: 1, cleaning: 3, statistics: 0 })
  await act('member-start', 'cleaning', '9', end)
  assert.deepEqual(await act('member-claim', 'cleaning', '9', end), { settled: true, source: 'trial' })
})

void test('预占后到期的会员任务领取失败，不隐式扣除试用，重试按可用权益领取', async t => {
  const { store, act, balance } = setupMembership(t)
  await grantPaidOrder(store, 'm', { owner: 'a', product: 'attendance-month', cents: 1990 }, start)
  const end = start + 30 * day
  assert.deepEqual(await act('member-start', 'attendance', 'b', end - 1), { settled: false, source: 'member' })
  await assert.rejects(act('member-claim', 'attendance', 'b', end))
  assert.equal((await balance()).trial.attendance, 1)
  assert.deepEqual(await act('member-start', 'attendance', 'b', end), { settled: false, source: 'trial' })
  assert.deepEqual(await act('member-claim', 'attendance', 'b', end), { settled: true, source: 'trial' })
  assert.equal((await balance()).trial.attendance, 0)
})

void test('试用任务预占后开通会员，领取按当时的模块权益结算', async t => {
  const { store, act, balance } = setupMembership(t)
  assert.deepEqual(await act('member-start', 'attendance', 'a'), { settled: false, source: 'trial' })
  await grantPaidOrder(store, 'm', { owner: 'a', product: 'attendance-month', cents: 1990 }, start + 1000)
  assert.deepEqual(await act('member-claim', 'attendance', 'a', start + 2000), { settled: true, source: 'member' })
  assert.equal((await balance()).trial.attendance, 1)
})

void test('考勤一批匹配多套规则，未匹配员工明确报错',()=>{
  const w=defaultWorkspace(false)
  const source={employees:[{id:'1',name:'甲',department:'仓库'},{id:'2',name:'乙',department:'办公室'}],punches:[],issues:[],layout:'mapped' as const,occupiedCells:0}
  const groups=[{by:'department' as const,value:'仓库',rules:w.rules}]
  assert.throws(()=>groupedReports(groups,source,'2026-11',w),/乙/)
  const result=groupedReports([...groups,{by:'employee',value:'2',rules:defaultWorkspace(true).rules}],source,'2026-11',w)
  assert.deepEqual(result.tables[0].rows.slice(1),[['1','部门 仓库','1'],['2','工号 2','1']])
  assert.ok(result.tables.some(t=>t.name==='1-工时表'))
  assert.ok(result.tables.some(t=>t.name==='2-工时表'))
})
void test('相同表头的新批次复用清洗步骤，人工修正不会带入新数据',()=>{
  const table:DataVersion={id:'fresh',label:'新表',sheetName:'新表',kind:'source',rows:[['部门'],[' 门店 ']],sourceRows:[2],date1904:false}
  const step:Query={action:'trim',columns:['部门'],mode:'',value:'',target:'',extra:'',sheet:'',decisions:[{id:1,original:'旧行',value:'旧修正'}]}
  const plan=cleaningTemplate([step],[])
  assert.equal(plan[0].decisions,undefined)
  assert.deepEqual(applyCleaningTemplate(plan,table,[]).rows,[['部门'],['门店']])
})

void test('数据统计单独试用和 19.9 元月卡；用尽、重领及旧钱包升级', async t=>{
 const {store,balance,act}=setupMembership(t)
 await store.put('member-wallet','a',{memberUntil:0,trial:{attendance:0,cleaning:1},packs:{attendance:0,cleaning:0}})
 await act('member-start','statistics','1');await act('member-cancel','statistics','1')
 assert.equal((await balance()).trial.statistics,1)
 await act('member-start','statistics','1');await act('member-claim','statistics','1')
 assert.equal((await balance()).trial.statistics,0);assert.equal((await balance()).trial.cleaning,1)
 assert.deepEqual(await act('member-start','statistics','1'),{settled:true,source:'trial'})
 await assert.rejects(act('member-start','statistics','2'))
 await grantPaidOrder(store,'stats',{owner:'a',product:'statistics-month',cents:1990},start)
 assert.equal((await balance()).moduleUntil.statistics,start+30*day)
 assert.deepEqual(await act('member-start','statistics','2'),{settled:false,source:'member'})
})
