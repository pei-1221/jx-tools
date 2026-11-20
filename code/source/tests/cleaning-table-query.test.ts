import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyQuery, gridOf, replayQuery } from '../src/cleaning/table-query.ts'
import type { Action, Query } from '../src/cleaning/table-query.ts'
import type { DataVersion } from '../src/domain/project.ts'
const input: DataVersion = {id:'a',label:'订单',kind:'source',sheetName:'订单',date1904:false,
  sourceRows:[2,3,4],rows:[['货号','数量','单价','优惠'],[' A ',2,100,10],['B',3,80,0],['B',1,150,20]]}
const prices: DataVersion = {...input,id:'b',sheetName:'映射',sourceRows:[2,3],rows:[['键','名称'],['A','鼠标'],['B','键盘']]}
function step(action:Action, overrides:Partial<Query>={}):Query {
  return {action,columns:[],mode:'',value:'',extra:'',sheet:'',target:'结果',...overrides}
}
void test('清洗、计算、整行排序、历史重放均不改变输入',()=>{
  const steps=[step('trim',{columns:['货号']}),step('formula',{value:'[数量]*[单价]-[优惠]'}),step('sort',{columns:['结果'],mode:'desc'})]
  const out=replayQuery(input,steps,[])
  assert.deepEqual(out.rows.slice(1).map(r=>r.at(-1)),[240,190,130])
  assert.deepEqual(out.sourceRows,[3,2,4])
  assert.equal(input.rows[1][0],' A ')
  assert.throws(()=>replayQuery(input,[step('formula',{value:'[数量]/0'})],[]),/第 2 行.*零/)
})
void test('汇总、组合去重、筛选及追加匹配',()=>{
  const clean=applyQuery(gridOf(input), step('trim',{columns:['货号']}),[],false)
  assert.deepEqual(applyQuery(clean,step('group',{columns:['货号'],mode:'sum',value:'数量'}),[],false).rows.slice(1),[['A',2],['B',4]])
  const matched = applyQuery(clean, step('tables',{mode:'match',sheet:'b',columns:['货号'],value:'键',extra:'名称'}),[prices],false)
  assert.deepEqual(matched.rows.slice(1).map(r=>r.at(-1)),['鼠标','键盘','键盘'])
  assert.equal(applyQuery(clean,step('tables',{mode:'append',sheet:'a'}),[input],false).rows.length,7)
  assert.deepEqual(applyQuery(clean,step('filter',{columns:['货号'],mode:'equals',value:'B'}),[],false).sourceRows,[3,4])
  assert.deepEqual(applyQuery(clean,step('unique',{columns:['货号','数量']}),[],false).sourceRows,[2,3,4])
  assert.deepEqual(applyQuery(clean,step('distinct',{columns:['货号']}),[],false).sourceRows,[2,3])
  assert.throws(()=>applyQuery(clean,step('tables',{mode:'match',columns:['货号'],sheet:'a',value:'货号',extra:'数量'}),[input],false),/重复/)
})
void test('表头金额、舍入和日期整理可重放，空白保留',()=>{
  const sample: DataVersion = {...input,rows:[['金额','日期'],['￥ 1,234.56 元','2026/11/1'],[null,'2026/11/2']],sourceRows:[2,3]}
  const query=[step('amount',{columns:['金额']}),step('round',{columns:['金额'],mode:'1'}),
    step('date',{columns:['日期'],mode:'YYYY-MM-DD'})]
  assert.deepEqual(replayQuery(sample,query,[]).rows.slice(1),[[1234.6,'2026-11-01'],[null,'2026-11-02']])
  assert.equal(sample.rows[1][0],'￥ 1,234.56 元')
})
