import test from 'node:test'
import assert from 'node:assert/strict'
import { attachImportedProject, createProject, resultVersion, type Project } from '../src/domain/project.ts'
import { backupFileLabels, backupHistory, backupSelection } from '../src/domain/backup-selection.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'

/** 两本工作簿各用独立标记，可检查是否意外把未选文件的内容带入下载包。 */
test('跨表结果随依赖选择恢复，取消勾选不会修改当前项目', async () => {
  const encoder = new TextEncoder()
  const main = createProject(encoder.encode('name,amount\ncurrent,1'), '当前.csv', 'cleaning')
  const current = main.sources![0]
  const extra = createProject(encoder.encode('name,amount\nprivate-other,2'), '历史.csv', 'cleaning', current.id)
  const related = extra.sources![0]
  const step = {action:'tables', mode:'append', sheet:extra.versions[0].id, columns:[], value:'', extra:'', target:''}
  const merged = resultVersion(main.versions[0],'cleaning',[...main.versions[0].rows,...extra.versions[0].rows.slice(1)],'cleaning',{tableSteps:[step]},'追加表')
  const project: Project = {...main,sources:[current,related],versions:[...main.versions,...extra.versions,merged],
    modules:{...main.modules,cleaning:{...main.modules.cleaning,resultId:merged.id}}}
  assert.match(backupHistory(project,[current.id]).omitted[0],/第 1 步引用「历史.csv」/)
  const selected = backupSelection(project,[current.id],current.id,'cleaning')
  const plain = await packProject(selected)
  assert.ok(!plain.includes('private-other') && !plain.includes('历史.csv'))
  const restored = await unpackProject(plain) as Project
  assert.equal(restored.modules.cleaning.resultId,undefined)
  assert.equal(restored.versions.length,1)
  assert.equal(project.modules.cleaning.resultId,merged.id)
  const complete = backupSelection(project,[current.id,related.id],current.id,'cleaning')
  const unlocked = await unpackProject(await packProject(complete,'test-backup'),'test-backup') as Project
  assert.equal(unlocked.modules.cleaning.resultId,merged.id)
  assert.equal(unlocked.sources?.length,2)
  const other = backupSelection(project,[related.id],current.id,'cleaning') as Project
  assert.equal(other.fileName,'历史.csv')
  assert.equal(other.versions[0].mergeOwnerId,undefined)
  assert.throws(() => backupSelection(project,[],current.id),/请选择/)
})

/** 同名工作簿和旧备份都应按来源识别。 */
test('备份来源标签跨模块、跨备份保留，旧文件按已有证据识别', async () => {
  const bytes = new TextEncoder().encode('name,amount\na,1')
  const clean = createProject(bytes,'同名.csv','cleaning')
  const attendance = createProject(bytes,'同名.csv','attendance')
  const project = attachImportedProject(clean,attendance,'attendance')
  const [first,second] = project.sources!
  const restored = await unpackProject(await packProject(project)) as Project
  assert.equal(backupFileLabels(restored).get(first.id),'数据清洗文件')
  assert.equal(backupFileLabels(restored).get(second.id),'考勤文件')
  const legacy = {...restored,sources:restored.sources!.map(file => ({...file,importedBy:undefined}))}
  assert.equal(backupFileLabels(legacy).get(first.id),'数据清洗文件')
  assert.equal(backupFileLabels(legacy).get(second.id),'考勤文件')
})
