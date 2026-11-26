import assert from 'node:assert/strict'
import test from 'node:test'
import { Store } from '../server/store.ts'
import { recordStore } from '../server/record-store.ts'
import { memberAction, grantPaidOrder } from '../server/user-account/membership.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { groupedReports, cleaningTemplate, applyCleaningTemplate } from '../src/membership/reuse-data.ts'
import type { DataVersion } from '../src/domain/project.ts'
import type { Query } from '../src/cleaning/table-query.ts'

void test('每模块试用、连续买次包、重复领取、失败释放和账号隔离',async()=>{
  const db=new Store(':memory:'), store=recordStore(db), now=Date.UTC(2026,10,26)
  const act=(action:string, module:string, key:string, owner='a')=>store.transaction(()=>memberAction(store,owner,now,action,module,key.repeat(64)))
  try {
    await act('member-start','cleaning','1')
    await assert.rejects(act('member-start','attendance','2'),/当前付费任务/)
    await act('member-cancel','cleaning','1')
    await act('member-start','attendance','2')
    const replies=await Promise.all([act('member-claim','attendance','2'),act('member-claim','attendance','2')])
    assert.ok(replies.every(r=>'source' in r && r.source==='trial'))
    await assert.rejects(act('member-start','attendance','3'),/试用已用完/)
    const order={owner:'a',product:'attendance-pack',cents:1990} as const
    await Promise.all([grantPaidOrder(store,'o1',order,now),grantPaidOrder(store,'o1',order,now)])
    await grantPaidOrder(store,'o2',order,now)
    await assert.rejects(grantPaidOrder(store,'o1',{...order,owner:'b'},now),/冲突/)
    await act('member-start','attendance','3')
    await act('member-claim','attendance','3')
    assert.deepEqual(await act('membership','',''),{memberUntil:0,trial:{attendance:0,cleaning:1},packs:{attendance:5,cleaning:0}})
    assert.deepEqual(await act('membership','','','b'),{memberUntil:0,trial:{attendance:1,cleaning:1},packs:{attendance:0,cleaning:0}})
  } finally {db.close()}
})
void test('按北京时间月末或季末续费，领取优先用会员，到期后原次包可用',async()=>{
  const db=new Store(':memory:'),store=recordStore(db),t=Date.parse('2027-01-31T18:00:00+08:00')
  const id='a'.repeat(64), later=Date.parse('2027-05-28T18:00:00+08:00')
  const act=(action:string,time=t,key=id)=>store.transaction(()=>memberAction(store,'a',time,action,'cleaning',key))
  try {
    await grantPaidOrder(store,'p',{owner:'a',product:'cleaning-pack',cents:1990},t)
    await act('member-start'); await grantPaidOrder(store,'m',{owner:'a',product:'month',cents:4900},t)
    assert.equal((await act('membership') as {memberUntil:number}).memberUntil,Date.parse('2027-02-28T18:00:00+08:00'))
    assert.deepEqual(await act('member-claim'),{settled:true,source:'member'})
    await grantPaidOrder(store,'q',{owner:'a',product:'quarter',cents:9900},t)
    assert.deepEqual(await act('membership'),{memberUntil:later,trial:{attendance:1,cleaning:1},packs:{attendance:0,cleaning:3}})
    await act('member-start',later,'b'.repeat(64));await act('member-claim',later,'b'.repeat(64))
    assert.deepEqual(await act('member-start',later,'c'.repeat(64)),{settled:false,source:'pack'})
  }finally{db.close()}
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
