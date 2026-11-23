import {test} from 'node:test'
import assert from 'node:assert/strict'
import {utils,write} from 'xlsx'
import type {Outputs} from '../src/workers/tasks.ts'
import {executeTask} from '../src/workers/tasks.ts'
import {createProject,migrateProject,resultVersion} from '../src/domain/project.ts'
import {exportWorksheet} from '../src/domain/spreadsheet.ts'
import {attachMergeFile} from '../src/cleaning/append-worksheet.ts'
import {gridOf,replayQuery} from '../src/cleaning/table-query.ts'
import type {Query} from '../src/cleaning/table-query.ts'
import {packProject,unpackProject} from '../src/domain/project-package.ts'

function step(action:Query['action'],values:Partial<Query>):Query {
  return {action,columns:[],mode:'',value:'',sheet:'',target:'',extra:'',...values}
}
function workbook(date1904=false):Uint8Array {
  const book=utils.book_new()
  book.Workbook={WBProps:{date1904}}
  const sheet=utils.aoa_to_sheet([['金额','交易日期','流水号'],[-580,date1904?44869:46331,'0011']])
  sheet.B2.z='yyyy/mm/dd'
  utils.book_append_sheet(book,sheet,'流水')
  utils.book_append_sheet(book,utils.aoa_to_sheet([['交易日期','备注'],['2026/11/05','报销']]),'缺列')
  return new Uint8Array(write(book,{type:'array',bookType:'xlsx'}))
}
const primary=()=>createProject(exportWorksheet([['流水号','金额','交易日期'],['0010',8000,46310]],'流水'),'10月流水.xlsx','cleaning')

void test('不同文件同名工作表按列名追加，备份恢复后能重放并导出日期',async()=>{
  const base=primary()
  const file=await executeTask({kind:'create',input:{file:new File([new Uint8Array(workbook())],'11月流水.xlsx'),tool:'cleaning',mergeOwnerId:base.sources![0].id}}) as Outputs['create']
  const [sheet,wrong]=file.versions
  assert.equal(sheet.label,'11月流水.xlsx · 流水')
  const plan=[step('tables',{mode:'append',sheet:sheet.id})]
  assert.throws(()=>replayQuery(base.versions[0],[{...plan[0],sheet:wrong.id}],file.versions),/缺少「流水号、金额」.*多出「备注」/)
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

void test('日期系统换算、CSV 前导零及重名表头检查',()=>{
  const base=primary(),owner=base.sources![0].id
  const add=(bytes:Uint8Array,name:string)=>{
    const source=createProject(bytes,name,'cleaning',owner).versions[0]
    return replayQuery(base.versions[0],[step('tables',{mode:'append',sheet:source.id})],[source])
  }
  assert.equal(add(workbook(true),'旧纪年.xlsx').rows[2][2],46331)
  assert.deepEqual(add(new TextEncoder().encode('金额,流水号,交易日期\n0,0001,2026/11/05'),'外部.csv').rows[2],['0001','0','2026/11/05'])
  assert.throws(()=>add(new TextEncoder().encode('金额,金额,交易日期\n0,0,2026/11/05'),'重名.csv'),/重名列「金额」/)
})
