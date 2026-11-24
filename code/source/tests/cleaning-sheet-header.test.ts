import assert from 'node:assert/strict'
import {test} from 'node:test'
import {utils,write,read} from 'xlsx'
import {activeHeaderIndex,preferredHeader,selectSheetHeader,withSheetHeader} from '../src/cleaning/sheet-header.ts'
import {createProject,versionById,migrateProject,resultVersion} from '../src/domain/project.ts'
import {packProject,unpackProject} from '../src/domain/project-package.ts'
import {exportWorksheet} from '../src/domain/spreadsheet.ts'
import {applyQuery,gridOf,replayQuery,type Query} from '../src/cleaning/table-query.ts'
import {address,type Review} from '../src/cleaning/query-review.ts'
import {planCleaningRollback} from '../src/cleaning/rollback.ts'

/** 两行前言、带时间格式的日期和无效金额。可指定工作表在 WPS 里的起始行列。 */
function bank(origin='A1') {
  const book=utils.book_new(), sheet=utils.aoa_to_sheet([])
  utils.sheet_add_aoa(sheet,[['交易流水'],['账户：示例'],['日期','对方户名','摘要','金额'],[45294,'远山','货款','待核对'],[45295,'青禾','文具',-320]],{origin})
  const start=utils.decode_cell(origin)
  sheet['!ref']=utils.encode_range(start,{r:start.r+4,c:start.c+3})
  for(const delta of [3,4]) sheet[utils.encode_cell({r:start.r+delta,c:start.c})].z='yyyy-mm-dd'
  utils.book_append_sheet(book,sheet,'明细')
  return createProject(new Uint8Array(write(book,{type:'array',bookType:'xlsx'})),'银行.xlsx','cleaning')
}
const numeric:Query={action:'number',mode:'',columns:['金额'],value:'',target:'',sheet:'',extra:'',review:true}
void test('第三行表头：原表坐标、日期导出、金额修正和项目恢复可复核',/* 验证第三行表头：原表坐标、日期导出、金额修正和项目恢复可复核。 */ async()=>{
  const project=bank(), raw=project.versions[0]
  const next=selectSheetHeader(project,raw,2)
  const input=versionById(next,next.modules.cleaning.inputId)
  assert.deepEqual(input.rows[0],['日期','对方户名','摘要','金额'])
  assert.deepEqual(input.sourceRows,[4,5]);assert.deepEqual(input.dateCells?.map(/* 读取变更表头后各日期字段的行坐标。 */ c=>c[0]),[1,2])
  const grid=gridOf(input), review:Review={issues:[],duplicates:[]}
  applyQuery(grid,numeric,[],false,review)
  const [bad]=review.issues
  assert.equal(address(grid,bad.row,bad.column,{r:0,c:0}),'D4')
  const step={...numeric,decisions:[{id:bad.id,original:bad.original,value:'8500'}]}
  const result=replayQuery(input,[step],[])
  assert.equal(result.rows[1][3],8500)
  const version=resultVersion(input,'cleaning',result.rows,'cleaning',{tableSteps:[step]},'金额')
  version.sourceRows=result.sourceRows;version.dateCells=result.dateCells
  next.versions.push(version);next.modules.cleaning.resultId=version.id
  const restored=migrateProject(await unpackProject(await packProject(next)))
  assert.equal(activeHeaderIndex(restored.versions,version),2)
  const back=versionById(restored,restored.modules.cleaning.inputId)
  assert.deepEqual(replayQuery(back,[step],[]),result)
  const ws=read(exportWorksheet(result.rows,'明细','xlsx',{date1904:false,cells:result.dateCells!})).Sheets['明细']
  assert.equal(ws.D2.v,8500);assert.equal(ws.A2.w,'2024-01-03')
  const first=selectSheetHeader(restored,restored.versions[0],0)
  assert.equal(first.modules.cleaning.inputId,raw.id)
  assert.equal(first.versions.length,3)
  assert.equal(preferredHeader(first.versions,first.versions[0]).id,raw.id)
  const repeated=selectSheetHeader(first,first.versions[0],2)
  assert.equal(repeated.modules.cleaning.inputId,input.id);assert.equal(repeated.versions.length,3)
  assert.equal(planCleaningRollback(restored,input.id).next.modules.cleaning.inputId,input.id)
  assert.equal(raw.rows[0][0],'交易流水')
})
void test('工作表区域不从 A1 开始时，选行与定位仍使用真实坐标',/* 验证工作表区域不从 A1 开始时，选行与定位仍使用真实坐标。 */ ()=>{
  const raw=bank('B5').versions[0],view=withSheetHeader(raw,2)
  assert.equal(raw.sheetStartRow,5);assert.equal(raw.sheetStartRow+2,7)
  assert.equal(address(gridOf(view),1,3,{r:4,c:1}),'E8')
  assert.throws(/* 验证越界行不能成为表头。 */ ()=>withSheetHeader(raw,5),/表头行/)
  assert.throws(/* 验证空行不能成为表头。 */ ()=>withSheetHeader({...raw,rows:[['前言'],[null]]},1),/空白行/)
})
void test('合并表重放沿用选中的对照表表头；旧步骤继续使用原来的首行',/* 验证合并表重放沿用选中的对照表表头；旧步骤继续使用原来的首行。 */ ()=>{
  const raw=bank().versions[0], view=withSheetHeader(raw,2)
  const q:Query={action:'tables',columns:[],value:'',mode:'append',extra:'',target:'',sheet:raw.id,sheetHeaderIndex:2}
  assert.equal(applyQuery(gridOf(view),q,[raw],false).rows.length,5)
  assert.throws(/* 验证联表时缺少正确表头设置会报错。 */ ()=>applyQuery(gridOf(view),{...q,sheetHeaderIndex:undefined},[raw],false),/同名|缺少/)
})
