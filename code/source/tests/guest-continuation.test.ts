import test from 'node:test'
import assert from 'node:assert/strict'
import {activeGuest,partitionGuest,registerGuest} from '../src/account/guest-project.ts'
import {initialGuest} from '../src/domain/local-project.ts'
import {createProject,attachImportedProject} from '../src/domain/project.ts'
import {validateProject} from '../src/domain/project-validation.ts'
const bytes=(text:string)=>new TextEncoder().encode(text)
void test('只接续当前文件，其他游客来源仍可独立恢复',()=>{
  const other=createProject(bytes('姓名,类别\n乙,旧表'),'旧表.csv','cleaning')
  const main=createProject(bytes('工号,日期\n1,2026-11-01'),'考勤.csv','attendance')
  const project=attachImportedProject(other,main,'attendance')
  const {current,remaining}=partitionGuest(project,'attendance')
  assert.deepEqual(current.sources?.map(s=>s.fileName),['考勤.csv'])
  assert.deepEqual(remaining?.sources?.map(s=>s.fileName),['旧表.csv'])
  assert.equal(current.modules.cleaning.inputId,'')
  assert.equal(remaining?.modules.attendance.inputId,'')
  validateProject(current);validateProject(remaining!)
  const clear=registerGuest({project,tool:'attendance',space:initialGuest,adopt(){}})
  assert.ok(activeGuest(initialGuest))
  assert.equal(activeGuest({owner:'another',generation:'initial'}),undefined)
  assert.equal(activeGuest({owner:null,generation:'new'}),undefined)
  clear();assert.equal(activeGuest(initialGuest),undefined)
})
