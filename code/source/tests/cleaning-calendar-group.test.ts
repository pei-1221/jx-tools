import {test} from 'node:test'
import assert from 'node:assert/strict'
import {read} from 'xlsx'
import {createProject, migrateProject, resultVersion} from '../src/domain/project.ts'
import {exportWorksheet} from '../src/domain/spreadsheet.ts'
import {packProject, unpackProject} from '../src/domain/project-package.ts'
import {calendarColumns,calendarKey} from '../src/cleaning/calendar-group.ts'
import {columnFilterValues} from '../src/cleaning/filter-values.ts'
import {applyQuery,gridOf,replayQuery,validateQueryPlan,type Query} from '../src/cleaning/table-query.ts'
import type {Review} from '../src/cleaning/query-review.ts'

const source=createProject(exportWorksheet([
  ['店铺','预计确认时间','金额'],['甲','2026-11-01 16:02:01',420.28],['甲','2026-11-01 16:02:15',2140.15],
  ['甲','2026-11-01 13:21:39',7662.56],['甲','2026-11-01 16:46:19',523],['甲','2026-11-01 13:21:40',5404.95],
  ['乙','2026-11-01 23:59:59.999',2],['甲','2026-11-02',1],['甲','2025-11-01',8],
  ['甲',null,4],['甲','  ',1],['甲','2026-02-30',6],
],'订单'),'订单.xlsx','cleaning')
const input=source.versions[0],grid=gridOf(input)
const q:Query={action:'group',columns:['店铺','预计确认时间'],mode:'sum',value:'金额',target:'合计',extra:'',sheet:'',
  calendarGroup:{column:'预计确认时间',unit:'day'},review:true}

void test('按天多键分组，可定位源表异常，复用修正并精确汇总',/* 验证按天多键分组，可定位源表异常，复用修正并精确汇总。 */ ()=>{
  const review:Review={issues:[],duplicates:[]}
  const out=applyQuery(grid,q,[],false,review)
  assert.deepEqual(out.rows.slice(1).map(/* 取各组结果核对汇总数值。 */ r=>r[2]),[16150.94,2,1,8,5,6])
  assert.deepEqual(columnFilterValues(out,1),['2026-11-01','2026-11-01','2026-11-02','2025-11-01','','2026-02-30'])
  const [bad]=review.issues
  assert.equal(review.issues.length,1)
  assert.deepEqual([bad.row,bad.column,bad.id],[11,1,12])
  const fixed={...q,decisions:[{id:bad.id,original:bad.original,value:'2026-11-01'}]}
  assert.equal(replayQuery(input,[fixed],[],true).rows[1][2],16156.94)
  assert.equal(grid.rows[bad.row][1],bad.original)
  const kept={...q,decisions:[{id:bad.id,original:bad.original}]}
  assert.deepEqual(replayQuery(input,[kept],[],true),out)
})

void test('按月计数及求和跨年独立，备份重放、筛选和 XLSX 复开均保留年月',/* 验证按月计数及求和跨年独立，备份重放、筛选和 XLSX 复开均保留年月。 */ async()=>{
  const monthly:Query={...q,calendarGroup:{column:'预计确认时间',unit:'month'}}
  const out=replayQuery(input,[monthly],[])
  assert.deepEqual(columnFilterValues(out,1),['2026-11','2026-11','2025-11','','2026-02-30'])
  assert.deepEqual(out.rows.slice(1).map(/* 读取各月各组的结果列。 */ r=>r[2]),[16151.94,2,8,5,6])
  assert.equal(replayQuery(input,[{...monthly,mode:'count'}],[]).rows[1][2],6)
  const version=resultVersion(input,'cleaning',out.rows,'cleaning',{tableSteps:[monthly],sourceColumns:out.sourceColumns,groupKeys:out.groupKeys},'按月')
  version.sourceRows=out.sourceRows;version.dateCells=out.dateCells
  const restored=migrateProject(await unpackProject(await packProject({...source,versions:[input,version]})))
  assert.deepEqual(gridOf(restored.versions[1]),out)
  assert.deepEqual(replayQuery(restored.versions[0],[monthly],[]),out)
  const bytes=exportWorksheet(out.rows,'月报','xlsx',{cells:out.dateCells!,date1904:false})
  assert.equal(read(bytes,{cellNF:true}).Sheets['月报'].B2.w,'2026-11')
  assert.equal(read(bytes).Sheets['月报'].C2.v,16151.94)
  const legacy={...q,calendarGroup:undefined}
  assert.equal(replayQuery(input,[legacy],[]).rows.length,grid.rows.length)
  assert.throws(/* 验证日期分组依据缺失时拒绝恢复。 */ ()=>validateQueryPlan([{...monthly,columns:['店铺']}]),/分组粒度/)
})

void test('Excel 两种日期系统、午夜、小数秒、虚构闰日、时间列与金额',/* 验证Excel 两种日期系统、午夜、小数秒、虚构闰日、时间列与金额。 */ ()=>{
  assert.equal(calendarKey(0.5,'day',true,'yyyy/m/d h:mm')?.text,'1904-01-01')
  assert.equal(calendarKey(61.9999999,'day',false,'yyyy-mm-dd hh:mm:ss')?.text,'1900-03-01')
  assert.throws(/* 验证虚构闰日不能参与日期分组。 */ ()=>calendarKey(60.1,'day',false,'yyyy/m/d'),/并不存在/)
  assert.throws(/* 验证纯时间不能按月归组。 */ ()=>calendarKey(0.5,'month',true,'h:mm:ss'),/核实日期/)
  assert.throws(/* 验证无格式日期序号须核实。 */ ()=>calendarKey(45294,'day',false),/核实日期/)
  assert.deepEqual(calendarColumns(grid,grid.headers),['预计确认时间'])
  const format={...grid,headers:['金额','时间'],rows:[['金额','时间'],[45294,0.5]],dateCells:[[1,1,'hh:mm','12:00']] as typeof grid.dateCells}
  assert.deepEqual(calendarColumns(format,format.headers),[])
})
