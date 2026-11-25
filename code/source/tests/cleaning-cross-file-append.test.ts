import {test} from 'node:test'
import assert from 'node:assert/strict'
import {read,utils,write} from 'xlsx'
import type {Outputs} from '../src/workers/tasks.ts'
import {executeTask} from '../src/workers/tasks.ts'
import {createProject,migrateProject,resultVersion} from '../src/domain/project.ts'
import {exportWorksheet} from '../src/domain/spreadsheet.ts'
import {attachMergeFile} from '../src/cleaning/append-worksheet.ts'
import {gridOf,replayQuery} from '../src/cleaning/table-query.ts'
import type {Query} from '../src/cleaning/table-query.ts'
import {packProject,unpackProject} from '../src/domain/project-package.ts'

/** 构造可覆盖参数的跨文件步骤。 */
function step(action:Query['action'],values:Partial<Query>):Query {
  return {action,columns:[],mode:'',value:'',sheet:'',target:'',extra:'',...values}
}
/** 生成含日期系统和单元格格式的测试工作簿。 */
function workbook(date1904=false):Uint8Array {
  const book=utils.book_new()
  book.Workbook={WBProps:{date1904}}
  const sheet=utils.aoa_to_sheet([['金额','交易日期','流水号'],[-580,date1904?44869:46331,'0011']])
  sheet.B2.z='yyyy/mm/dd'
  utils.book_append_sheet(book,sheet,'流水')
  utils.book_append_sheet(book,utils.aoa_to_sheet([['交易日期','备注'],['2026/11/05','报销']]),'缺列')
  return new Uint8Array(write(book,{type:'array',bookType:'xlsx'}))
}
const primary=/* 生成带金额和原始日期的主表。 */ ()=>createProject(exportWorksheet([['流水号','金额','交易日期'],['0010',8000,46310]],'流水'),'10月流水.xlsx','cleaning')

void test('不同文件同名工作表按列名追加，备份恢复后能重放并导出日期',/* 验证不同文件同名工作表按列名追加，备份恢复后能重放并导出日期。 */ async()=>{
  const base=primary()
  const file=await executeTask({kind:'create',input:{file:new File([new Uint8Array(workbook())],'11月流水.xlsx'),tool:'cleaning',mergeOwnerId:base.sources![0].id}}) as Outputs['create']
  const [sheet,wrong]=file.versions
  assert.equal(sheet.label,'11月流水.xlsx · 流水')
  const plan=[step('tables',{mode:'append',sheet:sheet.id})]
  assert.throws(/* 验证选错表时不会拼接不一致的字段。 */ ()=>replayQuery(base.versions[0],[{...plan[0],sheet:wrong.id}],file.versions),/缺少「流水号、金额」.*多出「备注」/)
  assert.equal(attachMergeFile(base,file,[]),base)
  const out=replayQuery(base.versions[0],plan,file.versions)
  assert.deepEqual(out.rows.slice(1),[['0010',8000,46310],['0011',-580,46331]])
  assert.deepEqual(out.dateCells?.[0]?.slice(0,2),[2,2])
  const withFile=attachMergeFile(base,file,plan)
  assert.deepEqual(withFile.modules,base.modules)
  const saved=resultVersion(base.versions[0],'cleaning',out.rows,'cleaning',{tableSteps:plan},'表格工作台')
  saved.sourceRows=out.sourceRows
  saved.dateCells=out.dateCells
  const restored=migrateProject(await unpackProject(await packProject({...withFile,versions:[...withFile.versions,saved]})))
  assert.deepEqual(gridOf(restored.versions.at(-1)!),replayQuery(restored.versions[0],plan,restored.versions))
  const sorted=replayQuery(restored.versions[0],[...plan,step('sort',{columns:['金额'],mode:'asc'})],restored.versions)
  assert.deepEqual(sorted.dateCells?.[0]?.slice(0,2),[1,2])
  const bytes=exportWorksheet(sorted.rows,'流水','xlsx',{date1904:false,cells:sorted.dateCells!})
  const dates=await executeTask({kind:'dates',input:{bytes,name:'合并.xlsx',sheet:'流水'}}) as Outputs['dates']
  assert.equal(dates?.dates.get(2)?.get(2)?.value,46331)
})

void test('日期系统换算、CSV 前导零及重名表头检查',/* 验证日期系统换算、CSV 前导零及重名表头检查。 */ ()=>{
  const base=primary(),owner=base.sources![0].id
  const add=/* 导入补充工作簿并重放追加步骤。 */ (bytes:Uint8Array,name:string)=>{
    const source=createProject(bytes,name,'cleaning',owner).versions[0]
    return replayQuery(base.versions[0],[step('tables',{mode:'append',sheet:source.id})],[source])
  }
  assert.equal(add(workbook(true),'旧纪年.xlsx').rows[2][2],46331)
  assert.deepEqual(add(new TextEncoder().encode('金额,流水号,交易日期\n0,0001,2026/11/05'),'外部.csv').rows[2],['0001','0','2026/11/05'])
  assert.throws(/* 验证重复列名的补充文件会被拒绝。 */ ()=>add(new TextEncoder().encode('金额,金额,交易日期\n0,0,2026/11/05'),'重名.csv'),/重名列「金额」/)
})

void test('追加后恢复并导出：WPS 短日期和时间用原数值显示，空值与混合文本保留', /* 验证追加后恢复并导出：WPS 短日期和时间用原数值显示，空值与混合文本保留。 */ async () => {
  const headers = ['日期', '时间', '备注']
  const source = utils.aoa_to_sheet([
    headers, [45294, 0.375, '正常'], ['2024-13-08', null, '异常'],
    [20240105, null, '普通数字'], [null, null, '空值'],
  ])
  source.A2.z = 'm/d/yy'
  source.B2.z = 'h:mm:ss'
  const book = utils.book_new()
  utils.book_append_sheet(book, source, '流水')
  const bytes = new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' }))
  const main = createProject(bytes, '主表.xlsx', 'cleaning')
  const file = createProject(bytes, '追加表.xlsx', 'cleaning', main.sources![0].id)
  const plan = [step('tables', { mode: 'append', sheet: file.versions[0].id })]
  const grid = replayQuery(main.versions[0], plan, file.versions)
  assert.deepEqual(grid.dateCells?.map(/* 读取追加行的日期坐标和显示值。 */ ([row, col, , text]) => [row, col, text]), [
    [1, 0, '2024/1/3'], [1, 1, '9:00:00'],
    [5, 0, '2024/1/3'], [5, 1, '9:00:00'],
  ])
  const saved = resultVersion(main.versions[0], 'cleaning', grid.rows, 'cleaning', {tableSteps: plan}, '追加')
  saved.dateCells = grid.dateCells
  saved.sourceRows = grid.sourceRows
  const project = attachMergeFile(main, file, plan)
  const restored = migrateProject(await unpackProject(await packProject({...project, versions: [...project.versions, saved]})))
  const result = gridOf(restored.versions.at(-1)!)
  assert.deepEqual(result, grid)
  const output = exportWorksheet(result.rows, '流水', 'xlsx', {date1904: false, cells: result.dateCells!})
  const reopened = read(output, {type: 'array', cellNF: true}).Sheets['流水']
  assert.deepEqual([reopened.A6.t, reopened.A6.v, reopened.A6.w], ['n', 45294, '2024/1/3'])
  assert.deepEqual([reopened.B6.t, reopened.B6.v, reopened.B6.w], ['n', 0.375, '9:00:00'])
  assert.equal(reopened.A7.v, '2024-13-08')
  assert.equal(reopened.A8.v, 20240105)
  assert.equal(reopened.A9, undefined)
})
