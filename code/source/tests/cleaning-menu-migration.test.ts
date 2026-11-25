import test from 'node:test'
import assert from 'node:assert/strict'
import { createProject, bindVersion, resultVersion, migrateProject } from '../src/domain/project.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'
import { packProject,unpackProject } from '../src/domain/project-package.ts'
import { validateProject } from '../src/domain/project-validation.ts'
import type { Panel } from '../src/cleaning/menu-placement.ts'
import { placeChild } from '../src/cleaning/menu-placement.ts'
import { replayQuery } from '../src/cleaning/table-query.ts'
import type { Action,Query } from '../src/cleaning/table-query.ts'
import { recoveredQuery } from '../src/cleaning/recovered-query.ts'
import { planCleaningRollback } from '../src/cleaning/rollback.ts'
import { saveCleaningPlan,executeCleaningPlan } from '../src/cleaning/project-actions.ts'
import type { CleaningStep } from '../src/cleaning/types.ts'

const sample=createProject(exportTables([{name:'名单',rows:[['姓名','工号'],[' 张  三　','JX\u200b001'],['李\u00a0四','同号'],['王五','同号'],[null,null]]}]),'示例.xlsx','cleaning')
const source=sample.versions[0]
/** 构造带核对标志的旧版清洗步骤。 */
function step(action:Action,columns:string[],extra:Partial<Query>={}):Query{
  return {action,columns,mode:'',sheet:'',target:'结果',value:'',extra:'',review:true,...extra}
}

void test('左右两级菜单均与箭头同向并保持在视窗内',/* 验证左右两级菜单均与箭头同向并保持在视窗内。 */ ()=>{
  for(const [x,side] of [[20,'right'],[1000,'left']] as const){
    let parent:Panel={left:x,top:200,width:176}
    for(let i=0;i<2;i++){
      const panel=placeChild(parent,660,5,{width:1200,height:710},side)
      assert.equal(panel.side,side)
      assert.equal(side==='left'?panel.left+panel.width:parent.left+parent.width,side==='left'?parent.left:panel.left)
      assert.ok(panel.top+180<=710)
      parent=panel
    }
  }
  assert.equal(placeChild({left:510,top:0,width:172},10,3,{width:720,height:500},'right').side,'left')
})

void test('空格工具按列处理，零宽字符单独清理；行处理保留源行',/* 验证空格工具按列处理，零宽字符单独清理；行处理保留源行。 */ ()=>{
  const text=/* 读取指定文本整理操作的首行结果。 */ (action:Action)=>replayQuery(source,[step(action,['姓名'])],[]).rows[1][0]
  assert.deepEqual([text('trim'),text('collapseSpaces'),text('removeSpaces')],['张  三',' 张 三 ','张三'])
  const plan=[step('removeSpaces',['姓名']),step('invisible',['工号']),step('removeEmptyRows',[]),step('markDuplicates',['工号'])]
  const out=replayQuery(source,plan,[])
  assert.deepEqual(out.sourceRows,[2,3,4])
  assert.deepEqual(out.rows.slice(1),[['张三','JX001',''],['李四','同号','重复'],['王五','同号','重复']])
  assert.equal(source.rows[1][1],'JX\u200b001')
})

void test('旧流程、人工草稿、备份恢复和新版步骤重放一致',/* 验证旧流程、人工草稿、备份恢复和新版步骤重放一致。 */ async()=>{
  const rules:CleaningStep[]=[{id:'spaces',operation:'removeSpaces',columns:[0]}]
  const legacy=executeCleaningPlan(saveCleaningPlan(sample,source.id,rules),source.id,rules)
  const snapshot=migrateProject(await unpackProject(await packProject(legacy)))
  const original=snapshot.versions[0],result=snapshot.versions.at(-1)!
  const plan=recoveredQuery(original,snapshot.modules.cleaning,result)!
  const out=replayQuery(original,plan,[])
  assert.deepEqual(out.rows,result.rows)
  assert.deepEqual(out.sourceRows,result.sourceRows)
  const draft=recoveredQuery(original,{...sample.modules.cleaning,draft:{edits:[{row:1,column:0,value:'张三'}],reason:'补录',previewed:true}})!
  assert.equal(replayQuery(original,draft,[]).rows[1][0],'张三')
  assert.equal(original.rows[1][0],' 张  三　')
})

void test('新版回退保留历史规则，结果可绑定考勤，已使用的版本受到保护',/* 验证新版回退保留历史规则，结果可绑定考勤，已使用的版本受到保护。 */ ()=>{
  const plan=[step('manual',['姓名'],{decisions:[{id:2,original:source.rows[1][0],value:'张三'}]})]
  const out=replayQuery(source,plan,[])
  const corrected={...resultVersion(source,'cleaning',out.rows,'cleaning',{tableSteps:plan},'修正姓名'),sourceRows:out.sourceRows}
  const later={...corrected,id:'later',parentId:corrected.id}
  const project={...sample,versions:[...sample.versions,corrected,later]}
  const rollback=planCleaningRollback(project,corrected.id)
  validateProject(rollback.next)
  assert.equal(rollback.next.modules.cleaning.resultId,corrected.id)
  const next=bindVersion(rollback.next,'attendance',corrected.id)
  assert.equal(next.modules.attendance.inputId,corrected.id)
  assert.equal(next.versions.find(/* 确认恢复的修正版本仍可定位。 */ v=>v.id===corrected.id)!.rows[1][0],'张三')
  assert.throws(/* 验证被考勤引用的数据版本受到回退保护。 */ ()=>planCleaningRollback(bindVersion(project,'attendance',later.id),corrected.id),/引用/)
})
