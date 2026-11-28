import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { makeDraft, materializeSingles, type Single } from '../src/membership/single-arrangements.ts'
const employees=[{id:'a',name:'甲',department:'销售'}]
const month='2026-11'
const transfer:Single={kind:'transfer',ids:['a'],whole:true,bands:[],from:'2026-10-02',to:'2026-10-03'}
const date:Single={kind:'date',rules:[{by:'all',value:'',period:'date',rest:true,when:'2026-10-28'}]}

void test('跨月清空日期，同月保留原日期，取消勾选的安排无需日期',()=>{
  assert.deepEqual(makeDraft(transfer,month).dates,['',''])
  assert.deepEqual(makeDraft(transfer,'2026-10').dates,[transfer.from,transfer.to])
  const workspace=defaultWorkspace(), base={groups:[],adjustments:[]}
  const draft={...makeDraft(date,month),selected:false}
  assert.deepEqual(materializeSingles(base,[draft],month,workspace,employees).adjustments,[])
})

for(const [label,four,lunch,hours] of [
  ['四次打卡',true,false,[3,4]],['两次扣午休',false,true,[3,5]],['两次不扣午休',false,false,[9]]
] as const)void test(label+'：重新计算调入班段并防止重复应用',()=>{
  const workspace=defaultWorkspace(four)
  workspace.rules.lunch={enabled:lunch,start:'12:00',end:'13:00'}
  const base={groups:[{by:'all' as const,value:'',rules:workspace.rules}],adjustments:[]}
  const rows=[{item:transfer,selected:true,dates:['2026-11-06','2026-11-07']}]
  const plan=materializeSingles(base,rows,month,workspace,employees)
  const incoming=plan.transfers![0].members[0].add
  assert.deepEqual(incoming.map(p=>(p.span[1]-p.span[0])/3600),hours)
  assert.deepEqual(materializeSingles(plan,rows,month,workspace,employees),plan)
})

void test('人员缺失、日期冲突或没有录入日期时整批不生效',()=>{
  const workspace=defaultWorkspace(),base={groups:[],adjustments:[]}
  const rows=[{item:date,dates:['2026-11-05'],selected:true}]
  const apply=(item:Single,dates:string[])=>materializeSingles(base,[...rows,{item,dates,selected:true}],month,workspace,employees)
  assert.throws(()=>apply(transfer,['2026-11-06','2026-11-06']))
  assert.throws(()=>apply({...transfer,ids:['gone']},['2026-11-06','2026-11-07']))
  assert.throws(()=>apply(date,['']))
  assert.deepEqual(base,{groups:[],adjustments:[]})
})
