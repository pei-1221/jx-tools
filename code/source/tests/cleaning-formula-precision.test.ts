import {test} from 'node:test'
import assert from 'node:assert/strict'
import { compileFormula } from '../src/cleaning/arithmetic.ts'
import { applyQuery, gridOf, replayQuery, type Query } from '../src/cleaning/table-query.ts'
import { restoreCleaningSums, sumPolicy, sumReview } from '../src/cleaning/restore-sums.ts'
import { createProject, resultVersion } from '../src/domain/project.ts'
import { exportWorksheet, importWorkbook, readWorksheet } from '../src/domain/spreadsheet.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { executeTask } from '../src/workers/tasks.ts'
import { columnTotal } from '../src/cleaning/table-totals.ts'

void test('精确计算有限小数、带符号金额、科学计数数值和超过12位的有限小数',/* 验证精确计算有限小数、带符号金额、科学计数数值和超过12位的有限小数。 */ ()=>{
  for (const [formula,want] of [
    ['19.9 * 3',59.7],['19.9-19.8',0.1],['1.2345*3',3.7035],['-(.2+.1)*2',-0.6],
    ['1/8',0.125],['1/10000000000000',1e-13],['0.123456789012345+0',0.123456789012345],
    ['(9007199254740993-9007199254740992)',1]
  ] as const) assert.equal(compileFormula(formula,[])([]),want)
  assert.equal(compileFormula('[金额]+[抵扣]',['金额','抵扣'])([1e-8,'-.000000001']),9e-9)
  assert.equal(compileFormula('[大数]-9007199254740992',['大数'])(['9007199254740993']),1)
})

void test('循环小数仅在公式末尾舍入，并处理除零、无效输入及超出可保存精度',/* 验证循环小数仅在公式末尾舍入，并处理除零、无效输入及超出可保存精度。 */ ()=>{
  for(const [formula,want] of [['100/3',33.333333333333],['100/3*3',100],['-2/3',-0.666666666667],
    ['(1/7+2/7)*7',3],['1/3/10000000000000',0]] as const)
    assert.equal(compileFormula(formula,[])([]),want)
  assert.throws(/* 验证精确为零的除数会报错。 */ ()=>compileFormula('1/(0.3-0.2-0.1)',[])([]),/除数为零/)
  assert.throws(/* 验证非数值字段不能参与乘法。 */ ()=>compileFormula('[金额]*3',['金额'])(['待核对']),/非数值/)
  assert.throws(/* 验证不能精确写回的公式结果会报错。 */ ()=>compileFormula('9007199254740992+1',[])([]),/精度/)
})

const formula:Query={action:'formula',columns:[],mode:'',value:'[金额]/[总份数]*[计入份数]',target:'分摊金额',sheet:'',extra:''}
void test('分摊列预览、应用、项目包恢复、表尾与 XLSX 复开一致',/* 验证分摊列预览、应用、项目包恢复、表尾与 XLSX 复开一致。 */ async()=>{
  const project=createProject(exportWorksheet([['金额','总份数','计入份数'],[100,3,1],[100,3,3]],'分摊明细'),'分摊明细.xlsx','cleaning')
  const src=project.versions[0], preview=applyQuery(gridOf(src),formula,[],false)
  const output=replayQuery(src,[formula],[])
  assert.deepEqual(preview,output)
  assert.deepEqual(output.rows.slice(1).map(/* 读取每行分摊后的结果列。 */ r=>r[3]),[33.333333333333,100])
  const version=resultVersion(src,'cleaning',output.rows,'cleaning',{sumPolicy,tableSteps:[formula]},'分摊')
  version.rows=version.rows.map(/* 模拟以前保存的浮点分摊结果。 */ (row,i)=>i===1 ? [...row.slice(0,3),100/3] : row)
  version.sourceRows=output.sourceRows
  project.versions.push(version)
  project.modules.cleaning.resultId=version.id
  const snapshot=await unpackProject(await packProject(project))
  const restored=await executeTask({kind:'prepare',input:{project:snapshot}}) as ReturnType<typeof restoreCleaningSums>
  const saved=restored.project.versions[1]
  assert.equal(sumReview(saved),undefined)
  assert.deepEqual(saved.rows,preview.rows)
  assert.equal(columnTotal(gridOf(saved),3),'133.333333333333')
  assert.equal(restoreCleaningSums(restored.project).changed,false)
  const exported=exportWorksheet(saved.rows,'分摊明细')
  assert.deepEqual(readWorksheet(importWorkbook(exported,'分摊明细.xlsx'),'分摊明细'),preview.rows)
})

void test('旧版已标记汇总策略的计算列重算后，派生汇总同步修复',/* 验证旧版已标记汇总策略的计算列重算后，派生汇总同步修复。 */ ()=>{
  const p=createProject(exportWorksheet([['品类','单价','数量'],['甲',19.9,3]],'明细'),'样表.xlsx','cleaning')
  const source=p.versions[0]
  const calc={...formula,value:'[单价]*[数量]',target:'金额'}
  const output=applyQuery(gridOf(source),calc,[],false)
  output.rows[1][3]=19.9*3
  const old=resultVersion(source,'cleaning',output.rows,'cleaning',{tableSteps:[calc],sumPolicy},'金额')
  old.sourceRows=output.sourceRows
  const group:Query={...calc,action:'group',columns:['品类'],mode:'sum',value:'金额',target:'小计'}
  const child=resultVersion(old,'cleaning',[['品类','小计'],['甲',19.9*3]],'cleaning',{tableSteps:[group],sumPolicy},'小计')
  p.versions.push(old,child)
  const restored=restoreCleaningSums(p).project
  assert.equal(restored.versions[1].rows[1][3],59.7)
  assert.equal(restored.versions[2].rows[1][1],59.7)
})
