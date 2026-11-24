import { headerIndex, selectSheetHeader } from './sheet-header.ts'
import { bindVersion, cleaningWorksheetVersions, dataRows, moduleVersions, toolNames, versionById } from '../domain/project.ts'
import type { CellEdit, DataVersion, Project } from '../domain/project.ts'
import { queryHistory, replayQuery } from './table-query.ts'
import { runCleaning } from './engine.ts'
import type { CleaningStep } from './types.ts'
import { validateCleaningSteps } from './validation.ts'

/** Prepare a complete replacement snapshot before presenting the destructive confirmation. */
/** 比较现有状态并确定回退清洗结果时涉及的记录。 */
export function planCleaningRollback(project: Project, targetId: string) {
  if (project.modules.cleaning.context)
    throw new Error('请先结束从考勤进入的人工修正。')
  const target = versionById(project, targetId)
  const versions = cleaningWorksheetVersions(moduleVersions(project, 'cleaning'), target.sheetName)
  const targetIndex = versions.indexOf(target)
  if (targetIndex < 0 || versionById(project, project.modules.cleaning.inputId).sheetName !== target.sheetName)
    throw new Error('请选择当前工作表的原始数据或清洗版本。')
  const removed = versions.slice(targetIndex + 1).filter(/* 保留满足“kind等于“cleaning””的记录。 */ (data) => data.kind === 'cleaning')
  if (!removed.length) throw new Error('此版本之后没有可删除的清洗版本。')
  const removeIds = new Set(removed.map(/* 转换 removed 中的每一项，返回标识。 */ ({ id }) => id))
  const retained = project.versions.filter(/* 保留满足“不满足“removeIds包含标识””的记录。 */ ({ id }) => !removeIds.has(id))
  const versionLabels = new Map(versions.map(/* 按历史顺序为每个版本标注易读的版本号。 */ (data, index) => [data.id, 'V' + (index + 1)]))
  const dependencies = new Set<string>()
  for (const data of retained) {
    if (data.parentId && removeIds.has(data.parentId))
      dependencies.add(data.label + ' 引用了 ' + versionLabels.get(data.parentId))
  }
  for (const tool of ['statistics', 'chart', 'attendance'] as const) {
    const id = project.modules[tool].inputId
    if (removeIds.has(id)) dependencies.add(toolNames[tool] + '正在使用 ' + versionLabels.get(id))
  }
  if (dependencies.size)
    throw new Error('无法回退。以下结果仍引用待删除版本：' + [...dependencies].join('；') + '。')

  if (headerIndex(target)!==undefined) {
    return {next:selectSheetHeader({...project,versions:retained},versionById(project,target.parentId!),headerIndex(target)!),
      targetLabel:versionLabels.get(target.id)!,removedLabels:removed.map(/* 列出回退操作涉及的版本名。 */ data=>versionLabels.get(data.id)!)}
  }
  const tableSteps=queryHistory(target)
  if(tableSteps && target.parentId){
    const parent=versionById(project,target.parentId)
    const restored=replayQuery(parent,tableSteps,project.versions.filter(/* 收集回退重算需要的源表。 */ v=>v.kind==='source'))
    if(JSON.stringify(restored.rows)!==JSON.stringify(dataRows(target)) || JSON.stringify(restored.sourceRows)!==JSON.stringify(target.sourceRows))
      throw new Error('保存的步骤与选定版本不一致，无法回退。')
    const bound=bindVersion(project,'cleaning',parent.id)
    return {
      next:{...bound,versions:retained,modules:{...bound.modules,cleaning:{
        inputId:parent.id,config:bound.modules.cleaning.config,resultId:target.id
      }}} as Project,
      targetLabel:versionLabels.get(target.id)!,
      removedLabels:removed.map(/* 显示将要移除的清洗版本。 */ data=>versionLabels.get(data.id)!)
    }
  }

  const lineage: DataVersion[] = []
  let base = target
  while (base.kind === 'cleaning' && base.parentId) {
    lineage.unshift(base)
    base = versionById(project, base.parentId)
  }

  const baseRows = new Map<number, number>()
  base.sourceRows.forEach(/* 将回退基线的原始行映射到当前版本的位置。 */ (source, index) => {
    if (source > 0) baseRows.set(source, baseRows.has(source) ? 0 : index + 1)
  })
  const steps: CleaningStep[] = []
  const usedIds = new Set<string>()
  for (const data of lineage) {
    const parent = versionById(project, data.parentId!)
    const config = data.operation?.config as { pipeline?: unknown; edits?: CellEdit[] } | undefined
    let segment: CleaningStep[]
    if (Array.isArray(config?.pipeline)) {
      validateCleaningSteps(config.pipeline, parent.rows[0]?.length ?? 0, dataRows(parent).length - 1)
      segment = config.pipeline
    } else if (data.label.startsWith('人工修正结果') && Array.isArray(config?.edits) && config.edits.length) {
      segment = [{
        id: data.id,
        operation: 'manualCorrection',
        columns: [...new Set(config.edits.map(/* 转换 edits 中的每一项，取出列。 */ (edit) => edit.column))],
        corrections: config.edits.map(/* 转换 edits 中的每一项，组装包含inputRow、列、original的记录。 */ (edit) => ({
          inputRow: edit.row,
          column: edit.column,
          original: parent.rows[edit.row]?.[edit.column] ?? null,
          value: edit.value,
          reason: data.operation?.reason || '已保存的人工修正',
        })),
      }]
    } else {
      throw new Error('这个版本包含旧版清洗记录，无法安全恢复成可编辑步骤。请选择更早的版本。')
    }
    for (const step of segment) {
      const id = usedIds.has(step.id) ? data.id + ':' + step.id : step.id
      usedIds.add(id)
      const corrections = step.corrections?.map(/* 重放人工修正前重新定位其源行，避免把旧操作应用到其他记录。 */ (correction) => {
        if (parent === base) return correction
        const inputRow = baseRows.get(parent.sourceRows[correction.inputRow - 1])
        if (!inputRow) throw new Error('无法确认历史人工修正对应的来源行，请选择更早的版本。')
        return { ...correction, inputRow }
      })
      steps.push({ ...step, id, ...(corrections ? { corrections } : {}) })
    }
  }

  if (lineage.length) {
    const reconstructed = runCleaning(base, steps, true)
    const savedRows = dataRows(target)
    if (JSON.stringify(reconstructed.rows) !== JSON.stringify(savedRows) ||
        JSON.stringify(reconstructed.sourceRows) !== JSON.stringify(target.sourceRows.slice(0, savedRows.length - 1)))
      throw new Error('无法从保存的步骤完整重现该版本，请选择更早的版本。')
  }

  const bound = bindVersion(project, 'cleaning', base.id)
  const next: Project = {
    ...bound,
    versions: retained,
    modules: {
      ...bound.modules,
      cleaning: {
        inputId: base.id,
        config: bound.modules.cleaning.config,
        pipeline: steps,
        replayVersionId: target.id,
      },
    },
  }
  return {
    next,
    targetLabel: versionLabels.get(target.id)!,
    removedLabels: removed.map(/* 列出只存在于被撤回路径上的版本，以便解释回退范围。 */ (data) => versionLabels.get(data.id)!),
  }
}
