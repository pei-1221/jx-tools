import assert from 'node:assert/strict'
import test from 'node:test'
import { previewFeedback,changeDescription } from '../src/cleaning/query-feedback.ts'
import { applyQuery,gridOf } from '../src/cleaning/table-query.ts'
import type { Action,Query } from '../src/cleaning/table-query.ts'
import type { Review } from '../src/cleaning/query-review.ts'
import { createProject } from '../src/domain/project.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'

const book=createProject(exportTables([{name:'样本',rows:[['编号','金额'],[1,10],[2,3.456],[3,'待定']]},{name:'查找表',rows:[['编号','备注'],[1,null],[2,'核准']]}]),'样本.xlsx','cleaning')
const base=gridOf(book.versions[0])
/** 为指定工具生成预览及对应反馈。 */
function preview(action:Action,columns:string[],options:Partial<Query>={}){
  const q:Query={action,columns,mode:'',target:'结果',value:'',extra:'',sheet:'',review:true,...options}
  const found:Review={issues:[],duplicates:[]}
  const out=applyQuery(base,q,book.versions,false,found)
  return {summary:previewFeedback(base,out,q,found),found,out}
}

void test('检查通过、实际变更与待核对分别统计',/* 验证检查通过、实际变更与待核对分别统计。 */ ()=>{
  assert.match(preview('required',['编号']).summary.message,/已检查 3 行，编号列没有空值/)
  const {summary,found}=preview('round',['金额'],{mode:'2'})
  assert.equal(summary.first,2)
  assert.match(summary.message,/修改 1 个单元格/)
  assert.equal(found.issues.length,1)
  assert.equal(changeDescription('12',12,'number'),'12（文本 → 数字）')
  assert.equal(changeDescription('JX\u200B001','JX001','invisible'),'移除 1 个零宽字符')
})
void test('结构预览区分排序、新列、追加与已匹配的空值',/* 验证结构预览区分排序、新列、追加与已匹配的空值。 */ ()=>{
  assert.equal(preview('sort',['编号'],{mode:'asc'}).summary.passed,true)
  assert.equal(preview('sort',['编号'],{mode:'desc'}).summary.column,undefined)
  assert.equal(preview('combine',['编号','金额']).summary.header,2)
  const match=preview('tables',['编号'],{mode:'match',sheet:book.versions[1].id,value:'编号',extra:'备注'})
  assert.equal(match.summary.message,'匹配 2 行，1 行未匹配')
  assert.equal(preview('tables',[],{mode:'append',sheet:book.versions[0].id}).summary.appendedFrom,4)
})
void test('旧项目的数字及日期规则与直接使用专用工具一致',/* 验证旧项目的数字及日期规则与直接使用专用工具一致。 */ ()=>{
  for(const [mode,action] of [['number','number'],['date','date']] as const){
    const old=preview('type',['金额'],{mode})
    const current=preview(action,['金额'],{mode:mode==='date'?'YYYY-MM-DD':''})
    assert.deepEqual(old.out,current.out)
    assert.deepEqual(old.found,current.found)
  }
})
