import test from 'node:test'
import assert from 'node:assert/strict'
import { applyQuery, validateQueryPlan, type Grid, type Query } from '../src/cleaning/table-query.ts'
import { previewFeedback } from '../src/cleaning/query-feedback.ts'

const tail: Query = {action:'removeTailRows', value:'1', columns:[], mode:'', target:'', extra:'', sheet:''}
const source: Grid = {headers:['编号','日期'], rows:[['编号','日期'],['A',45294],['B',45295],['A',45296],['尾注',null]],
  sourceRows:[4,5,6,7], sourceColumns:[0,1], dateCells:[[1,1,'yyyy-mm-dd','2024-01-03'],[2,1,'yyyy-mm-dd','2024-01-04'],[3,1,'yyyy-mm-dd','2024-01-05']]}

void test('预览末尾行不改原表；筛选、排序后以当前明细顺序删除，保留真实源行和日期', /* 验证预览末尾行不改原表；筛选、排序后以当前明细顺序删除，保留真实源行和日期。 */ () => {
  const after = applyQuery(source, tail, [], false)
  assert.deepEqual(after.sourceRows, [4,5,6])
  assert.equal(previewFeedback(source,after,tail,{issues:[],duplicates:[]}).message,'将删除末尾 1 行，保留 3 行')
  const filtered = applyQuery(after,{...tail,action:'filter',columns:['编号'],mode:'equals',value:'A'},[],false)
  const sorted = applyQuery(filtered,{...tail,action:'sort',columns:['日期'],mode:'desc'},[],false)
  const kept = applyQuery(sorted,tail,[],false)
  assert.deepEqual(kept.sourceRows,[6])
  assert.deepEqual(kept.dateCells,[[1,1,'yyyy-mm-dd','2024-01-05']])
  assert.deepEqual(kept.sourceColumns,[0,1])
  assert.equal(source.rows.at(-1)?.[0],'尾注')
})

void test('末尾行可批量删除或保留空表头，空结果和无效行数被拒绝', /* 验证末尾行可批量删除或保留空表头，空结果和无效行数被拒绝。 */ () => {
  const all = applyQuery(source,{...tail,value:'4'},[],false)
  assert.deepEqual(all.rows,[source.headers])
  assert.deepEqual(all.dateCells,[])
  assert.throws(/* 验证没有数据时不能再删除末尾行。 */ ()=>applyQuery(all,tail,[],false),/没有可删除/)
  for(const value of ['','0','-1','1.5','1e1','99999999999999999999']){
    assert.throws(/* 验证非法删除行数不能从项目包恢复。 */ ()=>validateQueryPlan([{...tail,value}]),/整数/)
    assert.throws(/* 验证非法行数不能执行删除。 */ ()=>applyQuery(source,{...tail,value},[],false),/整数/)
  }
  assert.throws(/* 验证不能删除超过现有记录的行数。 */ ()=>applyQuery(source,{...tail,value:'5'},[],false),/1 至 4/)
})
