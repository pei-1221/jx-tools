import assert from 'node:assert/strict'
import { test } from 'node:test'
import { read, utils, write } from 'xlsx'
import type { Cell } from '../src/domain/spreadsheet.ts'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
import { createProject, migrateProject, resultVersion } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { attachMergeFile } from '../src/cleaning/append-worksheet.ts'
import { nextMatchTitle } from '../src/cleaning/match-worksheet.ts'
import type { Review } from '../src/cleaning/query-review.ts'
import { applyQuery, gridOf, replayQuery, validateQueryPlan, type Query } from '../src/cleaning/table-query.ts'

const main = [['流水号','对方账号','订单号','交易金额'],['LS001','001','A01',100],['LS002','001','A02',200],['LS003','001','A03',300]]
const orders = [['银行账号','销售单号','项目名称'],['001','A01','装修项目'],['001','A02','设备项目']]

/** 创建包含多张匹配测试表的项目。 */
function project(sheets:Record<string,Cell[][]>, fileName:string, owner?:string) {
  const book = utils.book_new()
  for (const [name,rows] of Object.entries(sheets)) utils.book_append_sheet(book,utils.aoa_to_sheet(rows),name)
  const bytes = new Uint8Array(write(book,{type:'array',bookType:'xlsx'}))
  return createProject(bytes,fileName,'cleaning',owner)
}
/** 构造账号与订单号组合匹配步骤。 */
function match(sheet:string):Query {
  return {action:'tables',mode:'match',columns:['对方账号'],value:'银行账号',additionalMatchPairs:[['订单号','销售单号']],sheet,extra:'项目名称',target:'匹配项目'}
}

void test('两组条件支持同簿和跨簿，预览、项目恢复重放及导出结果一致',/* 验证两组条件支持同簿和跨簿，预览、项目恢复重放及导出结果一致。 */ async()=>{
  const base = project({流水:main},'银行流水.xlsx')
  const file = project({订单:orders},'订单档案.xlsx',base.sources![0].id)
  const [input] = base.versions
  const step = match(file.versions[0].id)
  const review:Review = {issues:[],duplicates:[]}
  const preview = applyQuery(gridOf(input),step,file.versions,false,review)
  assert.equal(review.matched,2)
  const expected = main.map(/* 构造预期带入字段及未匹配空值。 */ (row,i)=>[...row,['匹配项目','装修项目','设备项目',null][i]])
  assert.deepEqual(preview.rows,expected)
  const same = project({流水:main,订单:orders},'同簿.xlsx')
  assert.deepEqual(replayQuery(same.versions[0],[match(same.versions[1].id)],same.versions).rows,expected)
  const applied = attachMergeFile(base,file,[step])
  const saved = resultVersion(input,'cleaning',preview.rows,'cleaning',{tableSteps:[step]},'匹配')
  const restored = migrateProject(await unpackProject(await packProject({...applied,versions:[...applied.versions,saved]})))
  const config = restored.versions.at(-1)!.operation!.config as {tableSteps:Query[]}
  const output = replayQuery(restored.versions[0],config.tableSteps,restored.versions)
  assert.deepEqual(output.rows,expected)
  const exported = read(exportWorksheet(output.rows,'流水'),{type:'array'}).Sheets['流水']
  assert.deepEqual([exported.E2.v,exported.E3.v,exported.E4],['装修项目','设备项目',undefined])
})

void test('第三组条件可区分重键，缺列和重复条件有明确提示，旧单键仍可重放',/* 验证第三组条件可区分重键，缺列和重复条件有明确提示，旧单键仍可重放。 */ ()=>{
  const data = project({流水:[['账号','订单','行号'],['001','A',1],['001','A',1]],
    订单:[['账号','订单','行号','摘要'],['001','A',1,'首笔'],['001','A',2,'第二笔']]},'三条件.xlsx')
  const [input,other] = data.versions
  const step:Query = {action:'tables',mode:'match',columns:['账号'],value:'账号',additionalMatchPairs:[['订单','订单']],sheet:other.id,extra:'摘要',target:'摘要'}
  const run=/* 使用所给键组合重放匹配查询。 */ (change:Partial<Query>)=>replayQuery(input,[{...step,...change}],data.versions)
  assert.throws(/* 验证对方存在重复键时被拒绝。 */ ()=>run({}),/重复.*第 2、3 行/)
  assert.deepEqual(run({additionalMatchPairs:[['订单','订单'],['行号','行号']]}).rows.slice(1).map(/* 提取多键匹配后的带入值。 */ r=>r.at(-1)),['首笔','首笔'])
  assert.throws(/* 验证重复匹配条件被拒绝。 */ ()=>run({additionalMatchPairs:[['账号','账号']]}),/同一组匹配条件/)
  assert.throws(/* 验证匹配条件两侧都必须选择字段。 */ ()=>run({additionalMatchPairs:[['订单','']]}),/每组条件/)
  assert.throws(/* 验证残缺条件不能从项目包恢复。 */ ()=>validateQueryPlan([{...step,additionalMatchPairs:[['订单']]}]),/条件无效/)
  assert.equal(run({columns:['行号'],value:'行号',additionalMatchPairs:undefined}).rows[1].at(-1),'首笔')
})

void test('组合键支持分隔符和账号前导零，空条件值留空',/* 验证组合键支持分隔符和账号前导零，空条件值留空。 */ ()=>{
  const pairs:Cell[][] = [['a|b','c'],['a','b|c'],['001','x'],[1,'x'],[null,'x'],['a',null]]
  const data = project({流水:[['一','二'],...pairs],对照:[['甲','乙','结果'],...pairs.map(/* 为组合键样本附上唯一编号。 */ (row,i)=>[...row,i+1])]},'组合.xlsx')
  const step = {...match(data.versions[1].id),columns:['一'],value:'甲',extra:'结果',additionalMatchPairs:[['二','乙']] as [string,string][]}
  assert.deepEqual(replayQuery(data.versions[0],[step],data.versions).rows.slice(1).map(/* 取出匹配编号以核对每行归属。 */ row=>row.at(-1)),[1,2,3,4,null,null])
})

void test('日期作为第二个条件时可跨纪年匹配，带入的时间仍以 WPS 格式导出',/* 验证日期作为第二个条件时可跨纪年匹配，带入的时间仍以 WPS 格式导出。 */ ()=>{
  /** 构建指定日期系统且带时间格式的匹配表。 */
  function dated(date1904:boolean, owner?:string) {
    const sheet=utils.aoa_to_sheet([['账号','交易日','时间'],['001',date1904?44869:46331,0.375]])
    sheet.B2.z='yyyy/mm/dd'
    sheet.C2.z='h:mm:ss'
    const book=utils.book_new()
    book.Workbook={WBProps:{date1904}}
    utils.book_append_sheet(book,sheet,'流水')
    return createProject(new Uint8Array(write(book,{type:'array',bookType:'xlsx'})),'流水.xlsx','cleaning',owner)
  }
  const base=dated(false)
  const file=dated(true,base.sources![0].id)
  const step:Query={...match(file.versions[0].id),columns:['账号'],value:'账号',additionalMatchPairs:[['交易日','交易日']],extra:'时间',target:'订单时间'}
  const result=replayQuery(base.versions[0],[step],file.versions)
  assert.equal(result.rows[1][3],0.375)
  const book=read(exportWorksheet(result.rows,'结果','xlsx',{date1904:false,cells:result.dateCells!}),{type:'array',cellNF:true})
  assert.equal(book.Sheets['结果'].D2.w,'9:00:00')
})

void test('一次匹配可按勾选顺序带回多列，可改名，未匹配行的所有带入字段均留空',/* 验证一次匹配可按勾选顺序带回多列，可改名，未匹配行的所有带入字段均留空。 */ async()=>{
  const base=project({流水:main},'流水.xlsx')
  const extended=orders.map(/* 构造多字段匹配的预期输出。 */ (row,i)=>[...row,['客户名称','甲公司','乙公司'][i],['已付',0,100][i]])
  const file=project({订单:extended},'订单.xlsx',base.sources![0].id)
  const step:Query={...match(file.versions[0].id),extra:'',target:'',matchOutputs:[
    ['客户名称','客户名称'],['项目名称','所属项目'],['已付','已付金额'],
  ]}
  const review:Review={issues:[],duplicates:[]}
  const result=applyQuery(gridOf(base.versions[0]),step,file.versions,false,review)
  assert.equal(review.matched,2)
  assert.deepEqual(result.rows.map(/* 提取结果中新带入的字段。 */ r=>r.slice(4)),[
    ['客户名称','所属项目','已付金额'],['甲公司','装修项目',0],['乙公司','设备项目',100],[null,null,null],
  ])
  const attached=attachMergeFile(base,file,[step])
  const saved=resultVersion(base.versions[0],'cleaning',result.rows,'cleaning',{tableSteps:[step],sourceColumns:result.sourceColumns},'匹配')
  const restored=migrateProject(await unpackProject(await packProject({...attached,versions:[...attached.versions,saved]})))
  const config=restored.versions.at(-1)!.operation!.config as {tableSteps:Query[]}
  assert.deepEqual(replayQuery(restored.versions[0],config.tableSteps,restored.versions).rows,result.rows)
  const out=read(exportWorksheet(result.rows,'结果'),{type:'array'}).Sheets['结果']
  assert.deepEqual([out.E2.v,out.F2.v,out.G2.v,out.E4,out.F4,out.G4],['甲公司','装修项目',0,undefined,undefined,undefined])
})

void test('带入结果列可避开多重同名，重复、缺字段及无效别名不会覆盖主表',/* 验证带入结果列可避开多重同名，重复、缺字段及无效别名不会覆盖主表。 */ ()=>{
  assert.equal(nextMatchTitle('项目',['项目','项目（匹配）']),'项目（匹配 2）')
  const data=project({流水:main,订单:orders},'同簿.xlsx')
  const run=/* 按指定输出字段重放工作表匹配。 */ (fields:[string,string][])=>replayQuery(data.versions[0],[{...match(data.versions[1].id),matchOutputs:fields}],data.versions)
  assert.deepEqual(run([['销售单号','订单号（匹配）'],['项目名称','项目名称']]).rows[1].slice(-2),['A01','装修项目'])
  assert.throws(/* 验证同一来源字段不能重复带入。 */ ()=>run([['项目名称','甲'],['项目名称','乙']]),/选择一次/)
  assert.throws(/* 验证仅空格不同的别名会发生冲突。 */ ()=>run([['项目名称','同名'],['销售单号',' 同名 ']]),/新列名/)
  assert.throws(/* 验证别名不能覆盖主表列名。 */ ()=>run([['销售单号','订单号']]),/新列名/)
  assert.throws(/* 验证别名不接受空白。 */ ()=>run([['销售单号','  ']]),/新列名/)
  assert.throws(/* 验证不存在的带入字段会报错。 */ ()=>run([['不存在','新增']]),/带入的字段/)
})
