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

void test('游客接续、原项目恢复、退出与其他账号隔离，旧标签页与过期会话不能写入',async()=>{
  const {IDBFactory,IDBKeyRange}=await import('fake-indexeddb')
  globalThis.indexedDB=new IDBFactory()
  globalThis.IDBKeyRange=IDBKeyRange
  const {saveProject,loadProject,switchSpace,continueGuest,keptProjects,swapKeptProject,reuseTemplates}=await import('../src/domain/local-project.ts')
  const expires=Date.now()+60_000
  const guest=createProject(bytes('姓名,类别\n甲,分类'),'本月.csv','cleaning')
  const old=createProject(bytes('姓名,类别\n乙,分类'),'历史.csv','cleaning')
  const current=partitionGuest(guest,'cleaning').current
  await saveProject(guest,undefined)
  const previous=await switchSpace(initialGuest,'A')
  await saveProject(old,undefined,undefined,previous)
  const origin=await switchSpace(previous,null)
  await assert.rejects(continueGuest(origin,'A',expires,{...guest,revision:99},current),/变化/)
  await assert.rejects(continueGuest(origin,'A',Date.now()-1,guest,current),/变化/)
  assert.deepEqual(await loadProject(undefined,origin),guest)
  const account=await continueGuest(origin,'A',expires,guest,current)
  assert.deepEqual(await loadProject(undefined,account),current)
  await assert.rejects(loadProject(undefined,origin),/身份/)
  await reuseTemplates(account,'cleaning',{name:'本月',value:{trim:true}})
  const list=await keptProjects(account)
  assert.deepEqual(list.map(row=>row.name),['历史.csv'])
  await swapKeptProject(account,list[0].id,list[0].name,current)
  assert.deepEqual(await loadProject(undefined,account),old)
  assert.deepEqual((await keptProjects(account)).map(row=>row.name),['本月.csv'])
  const next=await switchSpace(account,null)
  assert.equal(await loadProject(undefined,next),undefined)
  const other=await switchSpace(next,'B')
  assert.equal(await loadProject(undefined,other),undefined)
  assert.deepEqual(await keptProjects(other),[])
  assert.equal(Object.keys(await reuseTemplates(other,'cleaning')).length,0)
  await assert.rejects(reuseTemplates(account,'cleaning',{name:'撤销',value:1}),/身份/)
})


void test('恢复摘要按同名工作簿的考勤月份区分，旧版沿用工作表名称', async () => {
  const { projectSummary } = await import('../src/domain/local-project.ts')
  const january = createProject(bytes('工号,日期\n1,2026-01-01'), '试岗.csv', 'attendance')
  const march = structuredClone(january)
  january.modules.attendance.config.month = '2026-01'
  march.modules.attendance.config.month = '2026-03'
  for (const [project, detail] of [[january, '2026 年 1 月考勤'], [march, '2026 年 3 月考勤']] as const) {
    assert.deepEqual(projectSummary(project), { title: '试岗.csv', detail })
  }
  march.modules.attendance.config.month = ''
  assert.equal(projectSummary(march).detail, '考勤月份未选择')
  assert.deepEqual(projectSummary({version:1, fileName:'旧表.csv', bytes:bytes(''), sheetName:'Sheet1'}),
    {title:'旧表.csv', detail:'Sheet1'})
})
