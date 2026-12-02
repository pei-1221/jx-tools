import { defaultAttendance, type ProjectSnapshot, type Tool } from './project.ts'
import { validateProject } from './project-validation.ts'

/** 追踪工作表来源和跨文件步骤，提前列出随未选文件一起略过的结果。 */
export function backupHistory(project: ProjectSnapshot, selected: string[]) {
  const retained = new Set<string>()
  const omitted: string[] = []
  if (project.version === 1 || !project.sources) return {retained, omitted}
  const chosen = new Set(selected)
  const owners = new Map<string,string>()
  const files = new Map(project.sources.map(file => [file.id,file.fileName]))
  for (const version of project.versions) {
    owners.set(version.id, version.sourceId ?? owners.get(version.parentId ?? '') ?? '')
  }
  for (const version of project.versions) {
    if (!chosen.has(owners.get(version.id)!)) continue
    if (version.parentId && !retained.has(version.parentId)) continue
    const config = version.operation?.config as {tableSteps?: {action: string; sheet: string}[]} | undefined
    const missing = config?.tableSteps?.findIndex(step => step.action === 'tables' && !chosen.has(owners.get(step.sheet) ?? '')) ?? -1
    if (missing >= 0 && config?.tableSteps) {
      const file = files.get(owners.get(config.tableSteps[missing].sheet) ?? '') ?? '缺失的工作表'
      omitted.push('「' + version.label + '」第 ' + (missing + 1) + ' 步引用「' + file + '」')
    } else retained.add(version.id)
  }
  return {retained, omitted}
}

/** 按本次所选文件生成独立快照，同时保留属于它们的历史、核对记录及模块状态。 */
export function backupSelection(project: ProjectSnapshot, selected: string[], currentId: string, tool?: Tool): ProjectSnapshot {
  if (!selected.length) throw Error('请选择至少一个文件。')
  if (project.version === 1 || !project.sources?.length) return project
  const chosen = new Set(selected)
  const sources = project.sources.filter(file => chosen.has(file.id))
  if (!sources.length || sources.length !== chosen.size) throw Error('文件清单已变化，请重新选择。')
  const main = sources.find(file => file.id === currentId) ?? sources[0]
  const {retained: ids} = backupHistory(project, selected)
  const versions = project.versions.filter(version => ids.has(version.id)).map(version =>
    version.mergeOwnerId && !chosen.has(version.mergeOwnerId) ? {...version, mergeOwnerId: undefined} : version)
  const first = versions.find(version => version.kind === 'source' && version.sourceId === main.id)
  if (!first) throw Error('未找到所选文件的工作表。')
  const modules = {...project.modules}
  const fallback = {inputId: '', config: {trimColumn: -1, deduplicate: true}}
  if (!ids.has(modules.cleaning.inputId)) modules.cleaning = fallback
  else {
    const cleaning = {...modules.cleaning}
    for (const field of ['resultId','redoId','replayVersionId'] as const) {
      if (cleaning[field] && !ids.has(cleaning[field]!)) delete cleaning[field]
    }
    modules.cleaning = cleaning
  }
  if (!ids.has(modules.attendance.inputId)) modules.attendance = defaultAttendance({...first, id: '', rows: []})
  for (const key of ['statistics','chart'] as const) {
    if (!ids.has(modules[key].inputId)) modules[key] = {inputId: '', config: {group: '', amount: ''}}
  }
  const preferred = tool ?? project.lastTool
  const mainVersions = new Set(versions.filter(version => version.sourceId === main.id).map(version => version.id))
  for (const version of versions) {
    if (version.parentId && mainVersions.has(version.parentId)) mainVersions.add(version.id)
  }
  const lastTool = mainVersions.has(modules[preferred].inputId) ? preferred :
    (Object.keys(modules) as Tool[]).find(key => mainVersions.has(modules[key].inputId)) ?? (Object.keys(modules) as Tool[]).find(key => modules[key].inputId) ?? 'cleaning'
  if (!modules[lastTool].inputId) modules.cleaning = {...fallback, inputId: first.id}
  const snapshot = {...project, sources, versions, modules, lastTool, fileName: main.fileName, bytes: main.bytes,
    sheetName: versions.find(version => version.id === modules[lastTool].inputId)?.sheetName ?? first.sheetName,
    cleaningReviews: project.cleaningReviews?.filter(review => ids.has(review.sourceVersionId))}
  validateProject(snapshot)
  return snapshot
}

const moduleFileNames = {cleaning:'数据清洗文件', attendance:'考勤文件', statistics:'数据统计文件', chart:'图表文件'}

/** 新项目使用导入模块；旧项目以原表的清洗导入标记或现有模块绑定识别，绝不依靠文件名。 */
export function backupFileLabels(project?: ProjectSnapshot): Map<string,string> {
  const labels = new Map<string,string>()
  if (!project || project.version === 1 || !project.sources) return labels
  const owners = new Map<string,string>()
  const cleaningImports = new Set<string>()
  for (const version of project.versions) {
    const owner = version.sourceId ?? owners.get(version.parentId ?? '')
    if (!owner) continue
    owners.set(version.id,owner)
    if (version.kind === 'source' && (version.sheetStartRow !== undefined || version.mergeOwnerId)) cleaningImports.add(owner)
  }
  for (const source of project.sources) {
    const origin = 'importedBy' in source ? source.importedBy : undefined
    const known = origin === 'cleaning' || origin === 'attendance' || origin === 'statistics' || origin === 'chart'
      ? origin : cleaningImports.has(source.id) ? 'cleaning' : undefined
    if (known) {labels.set(source.id,moduleFileNames[known]); continue}
    const bindings = (Object.keys(project.modules) as Tool[]).filter(tool => owners.get(project.modules[tool].inputId) === source.id)
    labels.set(source.id, bindings.length === 1 ? moduleFileNames[bindings[0]] : bindings.length ? '多模块使用' : '项目文件')
  }
  return labels
}
