import { test } from 'node:test'
import assert from 'node:assert/strict'
import { read } from 'xlsx'
import { applyQuery, gridOf, replayQuery, type Grid, type Query } from '../src/cleaning/table-query.ts'
import { createProject, resultVersion, migrateProject } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
import { offsetDate } from '../src/cleaning/date-offset.ts'
import { columnFilterValues } from '../src/cleaning/filter-values.ts'

/** 三种发货时刻，含一次重复和空白，并保留首笔的可人工核算金额。 */
function orders() {
  const data = [
    ['状态','发货时间','实付金额'],['已发货','2026-10-23 09:06:01',2545.65],['已发货','2026-10-23 09:06:01',0],
    ['已发货','2026-10-22 16:02:01',420.28],['已发货','2026-10-22 16:02:15',2140.15],['待发货',null,0],
  ]
  return createProject(exportWorksheet(data,'订单'),'订单.xlsx','cleaning')
}
/** 构造复用日期列的清洗步骤。 */
function step(action:Query['action'],columns:string[],props:Partial<Query>={}):Query {
  return {action,columns,mode:'',value:'',target:'',extra:'',sheet:'',...props}
}
const shift=step('dateOffset',['发货时间'],{mode:'add',value:'10',target:'预计确认时间'})
const group=step('group',['状态','预计确认时间'],{mode:'sum',value:'实付金额',target:'汇总结果'})

void test('日期加减到多键汇总，再筛选、排序、调整列序、保存恢复、导出重开',/* 验证日期加减到多键汇总，再筛选、排序、调整列序、保存恢复、导出重开。 */ async()=>{
  const project=orders(),source=project.versions[0]
  const plan=[shift,group,step('filter',['预计确认时间'],{mode:'notEmpty'}),step('sort',['预计确认时间'],{mode:'desc'}),
    step('distinct',['预计确认时间']),step('keepColumns',['预计确认时间','汇总结果']),step('orderColumns',['汇总结果','预计确认时间'])]
  const out=replayQuery(source,plan,[])
  const times=['2026-11-02 09:06:01','2026-11-01 16:02:15','2026-11-01 16:02:01']
  assert.deepEqual(columnFilterValues(out,1),times)
  assert.deepEqual(out.rows.slice(1).map(/* 提取日期分组结果供核对。 */ r=>r[0]),[2545.65,2140.15,420.28])
  const saved=resultVersion(source,'cleaning',out.rows,'cleaning',{tableSteps:plan,sourceColumns:out.sourceColumns,groupKeys:out.groupKeys},'汇总')
  saved.sourceRows=out.sourceRows; saved.dateCells=out.dateCells
  const restored=migrateProject(await unpackProject(await packProject({...project,versions:[source,saved]})))
  const result=gridOf(restored.versions[1])
  assert.deepEqual(result,replayQuery(restored.versions[0],plan,[]))
  const buffer=exportWorksheet(result.rows,'汇总','xlsx',{date1904:false,cells:result.dateCells!})
  const sheet=read(buffer,{cellNF:true}).Sheets['汇总']
  assert.equal(sheet.B2.w,times[0]);assert.equal(sheet.B2.t,'n');assert.equal(sheet.A2.v,2545.65)
  assert.deepEqual(columnFilterValues(gridOf(createProject(buffer,'复开.xlsx','cleaning').versions[0]),1),times)
})

void test('上下填充继承各来源单元格的显示格式，数字与文本拼接互不串用格式',/* 验证上下填充继承各来源单元格的显示格式，数字与文本拼接互不串用格式。 */ ()=>{
  const g:Grid={headers:['字段','金额'],rows:[['字段','金额'],[null,1],[45294,45294],[null,2],[0.375,3],[null,4],[45294,5],[null,6]],
    sourceRows:[2,3,4,5,6,7,8],dateCells:[[2,0,'yyyy/m/d','2024/1/3'],[4,0,'h:mm:ss','9:00:00']]}
  const down=applyQuery(g,step('fillDown',['字段']),[],false)
  assert.deepEqual(columnFilterValues(down,0),['','2024/1/3','2024/1/3','9:00:00','9:00:00','45294','45294'])
  const up=applyQuery(g,step('fillUp',['字段']),[],false)
  assert.deepEqual(columnFilterValues(up,0),['2024/1/3','2024/1/3','9:00:00','9:00:00','45294','45294',''])
  const combo=applyQuery(down,step('combine',['字段','金额'],{value:'｜',target:'摘要'}),[],false)
  assert.equal(combo.rows[2][2],'2024/1/3｜45294');assert.equal(combo.rows[5][2],'9:00:00｜4')
  assert.deepEqual(combo.dateCells,down.dateCells);assert.equal(g.rows[3][0],null)
})

void test('跨工作簿匹配与追加的原表日期参与分组后仍可复用',/* 验证跨工作簿匹配与追加的原表日期参与分组后仍可复用。 */ ()=>{
  const base=orders().versions[0]
  const serial=offsetDate('2026-11-02 09:06:01',0,true)
  const other=createProject(exportWorksheet([['状态','到账时间'],['已发货',serial.serial]],'对照','xlsx',
    {date1904:true,cells:[[1,1,'yyyy-mm-dd hh:mm:ss',serial.text]]}),'对照.xlsx','cleaning').versions[0]
  const matched=replayQuery(base,[step('tables',['状态'],{mode:'match',sheet:other.id,value:'状态',extra:'到账时间',target:'预计确认时间'}),group],[other])
  assert.deepEqual(columnFilterValues(matched,1),[serial.text,''])
  const primarySerial=offsetDate(serial.text,0,false).serial
  const primary=createProject(exportWorksheet([['状态','到账时间'],['已发货',primarySerial]],'主表','xlsx',
    {date1904:false,cells:[[1,1,'yyyy-mm-dd hh:mm:ss',serial.text]]}),'主表.xlsx','cleaning').versions[0]
  const appended=replayQuery(primary,[step('tables',[],{mode:'append',sheet:other.id}),step('group',['到账时间'],{mode:'count',target:'笔数'})],[other])
  assert.equal(appended.rows[1][1],2);assert.deepEqual(columnFilterValues(appended,0),[serial.text])
})
