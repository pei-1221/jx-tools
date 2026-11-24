import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createProject, resultVersion} from '../src/domain/project.ts'
import type {Project} from '../src/domain/project.ts'
import {packProject,unpackProject} from '../src/domain/project-package.ts'
import {exportWorksheet,importWorkbook,readWorksheet} from '../src/domain/spreadsheet.ts'
import {gridOf, replayQuery} from '../src/cleaning/table-query.ts'
import type {Query} from '../src/cleaning/table-query.ts'
import {columnTotal} from '../src/cleaning/table-totals.ts'
import {executeTask} from '../src/workers/tasks.ts'
import {restoreCleaningSums, sumReview, sumPolicy} from '../src/cleaning/restore-sums.ts'

const group:Query={action:'group',columns:['组'],mode:'sum',value:'金额',target:'汇总结果',extra:'',sheet:''}
const oldAmount=Array<number>(19).fill(0.03).reduce(/* 复现旧算法连续相加产生的浮点尾差。 */ (a,b)=>a+b,7661.99)

/** 生成带真实浮点尾差的历史结果，同时加入确实有较多小数位的原始金额。 */
function example(){
  const rows=[['组','金额'],['甲',7661.99],...Array.from({length:19},/* 构造同一组的多笔分金额明细。 */ ()=>['甲',0.03]),['乙',-1.2345],['丙',oldAmount]]
  const project=createProject(exportWorksheet(rows,'订单'),'订单.xlsx','cleaning')
  const source=project.versions[0]
  const snapshot=resultVersion(source,'cleaning',[['组','汇总结果'],['甲',oldAmount],['乙',-1.2345],['丙',source.rows.at(-1)![1]]],
    'cleaning',{tableSteps:[group]},'汇总')
  project.versions.push(snapshot)
  project.modules.cleaning.resultId=snapshot.id
  return project
}

void test('本机恢复及项目包恢复按明细重算，保留真实精度，表尾和导出使用同一结果',/* 验证本机恢复及项目包恢复按明细重算，保留真实精度，表尾和导出使用同一结果。 */ async()=>{
  assert.equal(oldAmount,7662.559999999995)
  const original=example()
  for(const snapshot of [original,await unpackProject(await packProject(original))]){
    const {project,changed}=await executeTask({kind:'prepare',input:{project:snapshot}}) as ReturnType<typeof restoreCleaningSums>
    assert.ok(changed)
    const [source,repaired]=project.versions
    assert.equal(project.modules.cleaning.resultId,repaired.id)
    assert.deepEqual(source,original.versions[0])
    const grid=gridOf(repaired)
    assert.deepEqual(grid.rows.slice(1),[['甲',7662.56],['乙',-1.2345],['丙',String(source.rows.at(-1)![1])]])
    assert.equal(columnTotal({...grid,rows:grid.rows.slice(0,3)},1),'7,661.3255')
    const book=importWorkbook(exportWorksheet(grid.rows,'导出'),'导出.xlsx')
    assert.equal(readWorksheet(book,'导出')[1][1],7662.56)
    const again=restoreCleaningSums(project)
    assert.equal(again.changed,false); assert.equal(again.project,project)
  }
  assert.equal(original.versions[1].rows[1][1],oldAmount)
})

void test('按父版本顺序修正后续筛选，保留原行数、历史编号及独立版本',/* 验证按父版本顺序修正后续筛选，保留原行数、历史编号及独立版本。 */ ()=>{
  const project=example(), grouped=project.versions[1]
  const filter:Query={...group,action:'filter',mode:'equals',columns:['组'],value:'甲'}
  const old=replayQuery(grouped,[filter],[])
  const filtered=resultVersion(grouped,'cleaning',old.rows,'cleaning',{tableSteps:[filter]},'筛选')
  project.versions.push(filtered)
  const repaired=restoreCleaningSums(project).project
  assert.equal(repaired.versions[2].id,filtered.id)
  assert.deepEqual(repaired.versions[2].rows,[['组','汇总结果'],['甲',7662.56]])
  assert.deepEqual(repaired.versions[2].sourceRows,filtered.sourceRows)
})

void test('失效的金额筛选、人工改值及缺少的关联表保留原结果供复核',/* 验证失效的金额筛选、人工改值及缺少的关联表保留原结果供复核。 */ ()=>{
  for(const after of [
    {...group,action:'filter',columns:['汇总结果'],mode:'equals',value:String(oldAmount)},
    {...group,action:'manual',columns:['汇总结果'],decisions:[{id:-1,original:oldAmount,value:'89.00'}]},
    {...group,action:'tables',mode:'append',sheet:'missing'}
  ] as Query[]){
    const project:Project=example(), saved=project.versions[1]
    if(after.action==='filter') {saved.rows=saved.rows.slice(0,2);saved.sourceRows=[0]}
    saved.operation!.config={tableSteps:[group,after]}
    const recovery=restoreCleaningSums(project)
    assert.ok(sumReview(recovery.project.versions[1]))
    assert.deepEqual(recovery.project.versions[1].rows,saved.rows)
    assert.equal(restoreCleaningSums(recovery.project).changed,false)
  }
})

void test('新算法标记及从未执行分组求和的项目直接恢复',/* 验证新算法标记及从未执行分组求和的项目直接恢复。 */ ()=>{
  const project=example()
  project.versions[1].operation!.config={tableSteps:[group],sumPolicy}
  assert.equal(restoreCleaningSums(project).project,project)
  project.versions[1].operation!.config={tableSteps:[{...group,mode:'count'}]}
  assert.equal(restoreCleaningSums(project).project,project)
})
