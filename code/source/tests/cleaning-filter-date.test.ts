import {test} from 'node:test'
import assert from 'node:assert/strict'
import {read} from 'xlsx'
import {filterCounts,columnFilterValues} from '../src/cleaning/filter-values.ts'
import {applyQuery,gridOf,replayQuery,validateQueryPlan} from '../src/cleaning/table-query.ts'
import type {Grid,Query} from '../src/cleaning/table-query.ts'
import type {Review} from '../src/cleaning/query-review.ts'
import {offsetDate} from '../src/cleaning/date-offset.ts'
import {createProject} from '../src/domain/project.ts'
import {exportWorksheet} from '../src/domain/spreadsheet.ts'

const filter:Query={action:'filter',mode:'equals',columns:['发货时间'],value:'',target:'',extra:'',sheet:''}
const offset:Query={...filter,action:'dateOffset',value:'10',mode:'add',target:'预计确认时间',review:true}

void test('筛选按全列显示值计数，多选取并集，空白与零可区分，编辑旧条件可重放',/* 验证筛选按全列显示值计数，多选取并集，空白与零可区分，编辑旧条件可重放。 */ ()=>{
  const grid:Grid={headers:['发货时间'],sourceRows:Array.from({length:25},/* 构造与表头行错开的原表行号。 */ (_,i)=>i+2),
    rows:[['发货时间'],...Array.from({length:20},/* 生成重复值以检查候选计数。 */ ()=>['甲']),[0],[null],['  '],['甲乙'],[45294]],
    dateCells:[[25,0,'yyyy/m/d','2024/1/3']]}
  const run=/* 按测试指定的条件执行筛选。 */ (q:Partial<Query>)=>applyQuery(grid,{...filter,...q},[],false)
  assert.deepEqual(filterCounts(columnFilterValues(grid,0)),[['甲',20],['0',1],['',2],['甲乙',1],['2024/1/3',1]])
  const kept=run({filterValues:['0','','2024/1/3']})
  assert.deepEqual(kept.sourceRows,[22,23,24,26]);assert.deepEqual(kept.dateCells,[[4,0,'yyyy/m/d','2024/1/3']])
  assert.deepEqual(filterCounts(columnFilterValues(kept,0)),[['0',1],['',2],['2024/1/3',1]])
  assert.equal(run({mode:'notEmpty'}).sourceRows.length,23)
  assert.equal(run({mode:'empty'}).sourceRows.length,2)
  assert.equal(run({mode:'contains',value:'甲',filterDisplay:true}).sourceRows.length,21)
  assert.equal(run({mode:'notContains',value:'甲',filterDisplay:true}).sourceRows.length,4)
  assert.equal(run({value:'45294'}).sourceRows.length,1)
  assert.throws(/* 验证空选择不能执行等值筛选。 */ ()=>run({filterValues:[]}),/至少选择/)
  assert.throws(/* 验证缺少包含文字时会报错。 */ ()=>run({filterDisplay:true,mode:'contains'}),/筛选文字/)
  assert.throws(/* 验证多选值不能用于包含模式。 */ ()=>validateQueryPlan([{...filter,mode:'contains',filterValues:['甲']}]));validateQueryPlan([filter])
})

void test('按自然日跨月、跨年、闰日，保留秒与工作簿纪年基准',/* 验证按自然日跨月、跨年、闰日，保留秒与工作簿纪年基准。 */ ()=>{
  assert.equal(offsetDate('2026-10-23 09:06:01',10,false).text,'2026-11-02 09:06:01')
  assert.equal(offsetDate('2024-03-01 23:59:59',-1,false).text,'2024-02-29 23:59:59')
  assert.equal(offsetDate('2026-12-31',1,true).text,'2027-01-01 00:00:00')
  assert.equal(offsetDate(59,1,false).serial,61)
  assert.equal(offsetDate(0,1,true).serial,1)
  assert.throws(/* 验证虚构日期序号不会被偏移。 */ ()=>offsetDate(60,1,false));assert.throws(/* 验证偏移不能超过支持的年份。 */ ()=>offsetDate('9999-12-31',1,false))
  assert.throws(/* 验证不存在的日期会被拒绝。 */ ()=>offsetDate('2026-02-29',1,false))
  assert.throws(/* 验证偏移不会静默丢弃小数秒。 */ ()=>offsetDate('2026-10-23 12:12:12.123',0,false))
})

void test('日期插入源列右侧，异常定位、更正与保留可重放，结果列可筛选并导出 Excel 日期',/* 验证日期插入源列右侧，异常定位、更正与保留可重放，结果列可筛选并导出 Excel 日期。 */ ()=>{
  const source=offsetDate('2026-10-23 09:06:01',0,false)
  const bytes=exportWorksheet([['发货时间','其他日期'],[source.serial,45294],['2026-13-12',null],[null,45294]],'订单','xlsx',
    {date1904:false,cells:[[1,0,'yyyy-mm-dd hh:mm:ss',source.text],[1,1,'yyyy/m/d','2024/1/3'],[3,1,'yyyy/m/d','2024/1/3']]})
  const data=createProject(bytes,'订单.xlsx','cleaning').versions[0]
  const before=gridOf(data)
  const review:Review={issues:[],duplicates:[]}
  const draft=applyQuery(before,offset,[],false,review)
  assert.deepEqual(draft.headers,['发货时间','预计确认时间','其他日期'])
  assert.deepEqual(draft.sourceColumns,[0,-1,1]);assert.deepEqual(draft.sourceRows,before.sourceRows)
  assert.deepEqual(draft.rows[2],['2026-13-12',null,null]);assert.equal(draft.rows[3][1],null)
  assert.equal(review.issues.length,1);assert.equal(review.issues[0].id,3)
  const decision={id:3,original:'2026-13-12'}
  assert.equal(replayQuery(data,[{...offset,decisions:[decision]}],[]).rows[2][1],null)
  const plan=[{...offset,decisions:[{...decision,value:'2026-10-23 09:06:01'}]},
    {...filter,columns:['预计确认时间'],filterValues:['2026-11-02 09:06:01']}]
  const output=replayQuery(data,JSON.parse(JSON.stringify(plan)),[])
  assert.deepEqual(output.sourceRows,[2,3]);assert.equal(output.rows[2][0],'2026-13-12')
  const sheet=read(exportWorksheet(output.rows,'订单','xlsx',{date1904:false,cells:output.dateCells!}),{cellNF:true}).Sheets['订单']
  assert.equal(sheet.B2.t,'n');assert.equal(sheet.B2.w,'2026-11-02 09:06:01');assert.equal(sheet.B3.v,sheet.B2.v)
  assert.equal(sheet.C2.w,'2024/1/3');assert.equal(sheet.A2.w,source.text)
  assert.throws(/* 验证偏移天数必须为整数。 */ ()=>replayQuery(data,[{...offset,value:'1.5'}],[]))
  assert.throws(/* 验证偏移结果列不能覆盖已有字段。 */ ()=>replayQuery(data,[{...offset,target:'其他日期'}],[]))
})
