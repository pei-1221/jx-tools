import type { CleaningStep } from '../cleaning/types.ts'
import type { AttendanceWorkspace } from './attendance-workbench/types.ts'
import { importWorkbook, readWorksheet, workbookDateEntries } from './spreadsheet.ts'
import type { Cell, ExportDates } from './spreadsheet.ts'

export type Tool = 'cleaning' | 'statistics' | 'chart' | 'attendance'
export const toolNames: Record<Tool, string> = {
  cleaning: '清洗',
  statistics: '统计',
  chart: '图表',
  attendance: '考勤',
}

export type LegacyProject = {
  version: 1
  fileName: string
  bytes: Uint8Array
  sheetName: string
  cleaningSheet?: string
}

export type DataVersion = {
  sheetStartRow?:number
  cleaningHeaderIndex?:number
  mergeOwnerId?: string
  dateCells?: ExportDates['cells']
  id: string
  label: string
  sheetName: string
  parentId?: string
  sourceId?: string
  kind: 'source' | 'cleaning' | 'statistics' | 'chart' | 'attendance-detail' | 'attendance-summary'
  rows: Cell[][]
  sourceRows: number[]
  date1904: boolean
  footerRows?: 1
  operation?: { module: Tool; config: unknown; reason: string }
}

export type CleaningConfig = { trimColumn: number; deduplicate: boolean }
export const manualCorrectionConfig: CleaningConfig = { trimColumn: -1, deduplicate: false }
export type CellEdit = { row: number; column: number; value: string }
export type CleaningDraft = { edits: CellEdit[]; reason: string; previewed: boolean }
export const emptyCleaningDraft: CleaningDraft = { edits: [], reason: '', previewed: false }
export type CleaningState = {
  pipeline?: CleaningStep[]
  replayVersionId?: string
  context?: 'attendance'
  inputId: string
  config: CleaningConfig
  draft?: CleaningDraft
  resultId?: string
  redoId?: string
}
export type SummaryState = {
  inputId: string
  config: { group: string; amount: string; report?: unknown }
  resultId?: string
}
export type AttendanceMapping = {
  shape: 'punches' | 'daily'
  employee: number
  date: number
  stamp: number
  arrival: number
  departure: number
}
export type AttendanceConfig = {
  mapping: AttendanceMapping
  month: string
  workdays: string
  start: string
  end: string
  inFrom: string
  inTo: string
  outFrom: string
  outTo: string
  grace: string
}
export type AttendanceState = {
  calculationPolicy?: string
  workbench?: AttendanceWorkspace
  inputId: string
  config: AttendanceConfig
  choices: Record<string, 'in' | 'out'>
  calculated: boolean
  detailId?: string
  summaryId?: string
}
export type ProjectSource = { id: string; fileName: string; bytes: Uint8Array }

export type Project = {
  version: 2 | 3 | 4
  cleaningReviews?: { sourceVersionId: string; entries: [string, string | null][] }[]
  sources?: ProjectSource[]
  id: string
  revision: number
  fileName: string
  bytes: Uint8Array
  sheetName: string
  lastTool: Tool
  versions: DataVersion[]
  modules: {
    cleaning: CleaningState
    statistics: SummaryState & {supplement?:{token:string;cleaning:CleaningState}}
    chart: SummaryState
    attendance: AttendanceState
  }
}
export type ProjectSnapshot = LegacyProject | Project

/** 按 ID 查找项目的数据版本。 */
export function versionById(project: Project, id: string): DataVersion {
  const data = project.versions.find(/* 查找首个满足“版本的标识等于标识”的记录。 */ (version) => version.id === id)
  if (!data) throw new Error('项目引用的数据版本不存在。')
  return data
}

/** 计算最近一次版本更新信息。 */
export function latestVersionUpdate(project: Project, input: DataVersion): DataVersion | undefined {
  /** 追踪一个版本的上游来源。 */
  const ancestors = (data: DataVersion) => {
    const ids = [data.id]
    let current = data
    while (current.parentId) {
      current = versionById(project, current.parentId)
      ids.push(current.id)
    }
    return ids
  }
  const origin = ancestors(input).at(-1)
  return project.versions
    .slice(project.versions.indexOf(input) + 1)
    .filter(/* 从候选版本中找出与当前版本具有相应继承关系的结果。 */ (data) => {
      const lineage = ancestors(data)
      return (
        (data.kind === input.kind && lineage.at(-1) === origin) ||
        (data.kind === 'cleaning' && lineage.includes(input.id))
      )
    })
    .at(-1)
}

/** 提取参与业务处理的数据行。 */
export function dataRows(data: Pick<DataVersion,'rows'|'footerRows'>): Cell[][] {
  return data.footerRows ? data.rows.slice(0, -data.footerRows) : data.rows
}

/** 结合表头建议列映射。 */
export function suggestMapping(rows: Cell[][]): AttendanceMapping {
  const header = (rows[0] ?? []).map(/* 规范表头文字后按常见名称推断考勤字段。 */ (cell) => String(cell ?? '').trim())
  /** 从映射中定位指定字段。 */
  const column = (names: string[]) => header.findIndex(/* 定位首个满足“names包含名称”的记录位置。 */ (name) => names.includes(name))
  const arrival = column(['上班时间', '上班卡', '签到时间', '上班打卡'])
  const departure = column(['下班时间', '下班卡', '签退时间', '下班打卡'])
  return {
    shape: arrival >= 0 || departure >= 0 ? 'daily' : 'punches',
    employee: column(['员工号', '工号', '员工编号', '人员编号', '姓名', '员工姓名']),
    date: column(['日期', '考勤日期', '打卡日期']),
    stamp: column(['打卡时间', '打卡日期时间', '时间', '签到时间']),
    arrival,
    departure,
  }
}

/** 生成初始考勤配置。 */
export function defaultAttendance(data: DataVersion): AttendanceState {
  return {
    inputId: data.id,
    config: {
      mapping: suggestMapping(data.rows),
      month: '',
      workdays: '',
      start: '09:00',
      end: '17:30',
      inFrom: '08:00',
      inTo: '14:00',
      outFrom: '12:00',
      outTo: '19:00',
      grace: '0',
    },
    choices: {},
    calculated: false,
  }
}

/** 创建项目并登记初始数据版本。 */
export function createProject(bytes: Uint8Array, fileName: string, tool: Tool, mergeOwnerId?:string): Project {
  const sourceId = crypto.randomUUID()
  const captureDates = tool === 'cleaning' && /\.xlsx?$/i.test(fileName)
  const workbook = importWorkbook(bytes, fileName, captureDates ? true : undefined)
  if (!workbook.SheetNames.length) throw new Error('文件中没有可用工作表。')
  const versions: DataVersion[] = workbook.SheetNames.map(/* 转换 SheetNames 中的每一项，从指定工作表读取单元格行列，生成随机标识。 */ (sheetName) => {
    const rows = readWorksheet(workbook, sheetName, captureDates)
    const dateCells: ExportDates['cells'] = []
    if (captureDates) {
      for (const [col, entries] of workbookDateEntries(workbook,sheetName)?.dates ?? [])
        for (const [row, cell] of entries)
          if (row > 1) dateCells.push([row-1,col,cell.format,cell.text])
    }
    return {
      ...(tool==='cleaning' && {sheetStartRow:Number(workbook.Sheets[sheetName]['!ref']?.match(/^[A-Z]+(\d+)/)?.[1]??1)}),
      ...(mergeOwnerId && {mergeOwnerId}), ...(dateCells.length && {dateCells}),
      id: crypto.randomUUID(),
      label: mergeOwnerId ? fileName + ' · ' + sheetName : sheetName + ' · 原始数据',
      sheetName,
      kind: 'source',
      sourceId,
      rows,
      sourceRows: rows.slice(1).map(/* 数据源行号包含表头，因此首条数据对应电子表格第二行。 */ (_, index) => index + 2),
      date1904: !!workbook.Workbook?.WBProps?.date1904,
    }
  })
  const first = versions[0]
  return {
    version: 3,
    sources: [{ id: sourceId, fileName, bytes }],
    id: crypto.randomUUID(),
    revision: 0,
    fileName,
    bytes,
    sheetName: first.sheetName,
    lastTool: tool,
    versions,
    modules: {
      cleaning: {
        inputId: tool === 'cleaning' ? first.id : '',
        config: {
          trimColumn: tool === 'cleaning' ? (first.rows[0]?.indexOf('名称') ?? -1) : -1,
          deduplicate: true,
        },
      },
      statistics: {
        inputId: tool === 'statistics' ? first.id : '',
        config: { group: '', amount: '' },
      },
      chart: { inputId: tool === 'chart' ? first.id : '', config: { group: '', amount: '' } },
      attendance: defaultAttendance(tool === 'attendance' ? first : { ...first, id: '', rows: [] }),
    },
  }
}

/** 将旧项目转换为当前结构并保留数据来源。 */
export function migrateProject(snapshot: ProjectSnapshot): Project {
  if (snapshot.version !== 1) {
    if (snapshot.version === 3 || snapshot.version === 4) return snapshot
    const sourceId = crypto.randomUUID()
    return {
      ...snapshot,
      version: 3,
      sources: [{ id: sourceId, fileName: snapshot.fileName, bytes: snapshot.bytes }],
      versions: snapshot.versions.map(/* 转换 各版本 中的每一项，按kind等于“来源”选择对应结果。 */ (data) =>
        data.kind === 'source' ? { ...data, sourceId } : data
      ),
    }
  }
  const project = createProject(snapshot.bytes, snapshot.fileName, 'cleaning')
  const selected = project.versions.find(/* 查找首个满足“版本的工作表名称等于工作表名称”的记录。 */ (version) => version.sheetName === snapshot.sheetName)
  if (!selected) throw new Error('保存的工作表不存在。')
  let next = bindVersion(project, 'cleaning', selected.id)
  next = bindVersion(next, 'statistics', selected.id)
  next = bindVersion(next, 'chart', selected.id)
  next = bindVersion(next, 'attendance', selected.id)
  if (snapshot.cleaningSheet) {
    const source = project.versions.find(/* 查找首个满足“版本的工作表名称等于cleaningSheet”的记录。 */ (version) => version.sheetName === snapshot.cleaningSheet)
    const column = source?.rows[0]?.indexOf('名称') ?? -1
    if (!source || column < 0) throw new Error('保存的清洗步骤与工作表不匹配。')
    const output = cleanVersion(
      source,
      { trimColumn: column, deduplicate: true },
      [],
      '从 v1 项目迁移清洗步骤'
    )
    next = { ...next, versions: [...next.versions, output] }
    if (source.id === selected.id) {
      next = {
        ...next,
        modules: { ...next.modules, cleaning: { ...next.modules.cleaning, resultId: output.id } },
      }
      next = bindVersion(next, 'statistics', output.id)
      next = bindVersion(next, 'chart', output.id)
      next = bindVersion(next, 'attendance', output.id)
    }
  }
  return { ...next, lastTool: 'cleaning' }
}

/** 将工具绑定到选定输入版本。 */
export function bindVersion(project: Project, tool: Tool, id: string): Project {
  const data = versionById(project, id)
  const state = project.modules[tool]
  if (state.inputId === id) return { ...project, lastTool: tool }
  let modules: Project['modules']
  if (tool === 'cleaning') {
    const context =
      data.kind === 'cleaning' && data.parentId === project.modules.cleaning.inputId
        ? project.modules.cleaning.context
        : undefined
    modules = {
      ...project.modules,
      cleaning: {
        inputId: id,
        ...(context ? { context } : {}),
        config: { trimColumn: data.rows[0]?.indexOf('名称') ?? -1, deduplicate: !context },
      },
    }
  } else if (tool === 'attendance') {
    const previous = project.modules.attendance
    modules = {
      ...project.modules,
      attendance: {
        ...defaultAttendance(data),
        workbench: previous.workbench
          ? (/* 向上追踪当前版本的根来源，按 ID 查找项目的数据版本。 */ () => {
              /** 向上追踪当前版本的根来源。 */
              const root = (version: DataVersion): string =>
                version.parentId ? root(versionById(project, version.parentId)) : version.id
              const sameOrigin =
                root(data) ===
                (previous.inputId ? root(versionById(project, previous.inputId)) : undefined)
              return {
                ...previous.workbench,
                ...(!sameOrigin ? {roster:undefined} : {}),
                supplements: sameOrigin ? previous.workbench.supplements : [],
                journal: sameOrigin ? previous.workbench.journal : [],
                ...(!sameOrigin && previous.workbench.punchOverrides ? { punchOverrides: [] } : {}),
                ...(!sameOrigin && previous.workbench.punchAudit ? { punchAudit: [] } : {}),
              }
            })()
          : undefined,
        config: {
          ...previous.config,
          mapping:
            JSON.stringify(
              previous.inputId ? versionById(project, previous.inputId).rows[0] : undefined
            ) === JSON.stringify(data.rows[0])
              ? previous.config.mapping
              : suggestMapping(data.rows),
        },
      },
    }
  } else {
    const previous = project.modules[tool]
    const sameHeaders =
      JSON.stringify(state.inputId ? versionById(project, state.inputId).rows[0] : undefined) ===
      JSON.stringify(data.rows[0])
    modules = {
      ...project.modules,
      [tool]: {
        inputId: id,
        config: sameHeaders ? previous.config : { group: '', amount: '' },
      },
    }
  }
  return { ...project, sheetName: data.sheetName, lastTool: tool, modules }
}

/** Resolve a derived version back to the immutable imported file. */
/** 定位指定版本关联的输入源。 */
export function sourceForVersion(project: Project, id: string): ProjectSource {
  let data = versionById(project, id)
  while (data.parentId) data = versionById(project, data.parentId)
  const source = project.sources?.find(/* 查找首个满足“文件的标识等于sourceId”的记录。 */ (file) => file.id === data.sourceId)
  if (source) return source
  if (project.version === 2)
    return { id: 'legacy', fileName: project.fileName, bytes: project.bytes }
  throw new Error('数据版本对应的原始文件不存在。')
}

/** Import into one module only. Preserve all source files, history and other module states. */
/** 将文件导入指定工具并登记新版本。 */
export function importModuleFile(
  project: Project,
  bytes: Uint8Array,
  fileName: string,
  tool: Tool
): Project {
  const current = migrateProject(project)
  const imported = createProject(bytes, fileName, tool)
  return attachImportedProject(current, imported, tool)
}

/** Attach already parsed data; UI never reparses files in a commit callback. */
/** 把导入结果接入已有项目。 */
export function attachImportedProject(current: Project, imported: Project, tool: Tool): Project {
  return {
    ...current,
    lastTool: tool,
    sources: [...current.sources!, ...imported.sources!],
    versions: [...current.versions, ...imported.versions],
    modules: { ...current.modules, [tool]: imported.modules[tool] },
  }
}

/** Module selectors show only the currently bound file and its derived versions. */
/** 列出当前工具可使用的版本。 */
export function moduleVersions(project: Project, tool: Tool): DataVersion[] {
  const id = project.modules[tool].inputId
  if (!id) return []
  const source = sourceForVersion(project, id)
  return project.versions.filter(/* 保留满足“标识等于来源的标识”的记录。 */ (data) => sourceForVersion(project, data.id).id === source.id)
}

/** 列出可用于清洗的工作表版本。 */
export function cleaningWorksheetVersions(versions: DataVersion[], sheetName: string) {
  return versions.filter(/* 保留同一工作表的原始输入和清洗结果版本。 */ (data) =>
    data.sheetName === sheetName && (data.kind === 'source' || data.kind === 'cleaning')
  )
}

/** 生成新的处理结果版本。 */
export function resultVersion(
  input: DataVersion,
  kind: DataVersion['kind'],
  rows: Cell[][],
  module: Tool,
  config: unknown,
  reason: string
): DataVersion {
  return {
    id: crypto.randomUUID(),
    parentId: input.id,
    sheetName: input.sheetName,
    label:
      (kind === 'attendance-detail'
        ? '考勤明细'
        : kind === 'attendance-summary'
          ? '考勤汇总'
          : toolNames[module] + '结果') +
      ' · ' +
      input.sheetName,
    kind,
    rows,
    sourceRows: rows.slice(1).map(/* 没有可追溯源行的结果使用零值标记。 */ () => 0),
    date1904: input.date1904,
    ...(kind === 'statistics' || kind === 'chart' || kind === 'attendance-summary'
      ? { footerRows: 1 as const }
      : {}),
    operation: { module, config, reason },
  }
}

/** 提取手工修改影响的明细行。 */
function editedDetailRows(input: DataVersion, edits: CellEdit[]): Cell[][] {
  if (!input.rows[0]?.length) throw new Error('工作表为空，请选择包含表头和数据的工作表。')
  const rows = dataRows(input).map(/* 复制输入行后再填入手工编辑，保留旧版本的原始数据。 */ (row) => [...row])
  for (const edit of edits) {
    if (
      edit.row < 1 ||
      edit.row >= rows.length ||
      edit.column < 0 ||
      edit.column >= rows[0].length
    ) {
      throw new Error('修正位置无效。')
    }
    rows[edit.row][edit.column] = edit.value
  }
  return rows
}

/** 将手工修正保存为独立版本。 */
export function manualCorrectionVersion(input: DataVersion, edits: CellEdit[], reason: string): DataVersion {
  if (!edits.length) throw new Error('请先修改单元格。')
  if (!reason.trim()) throw new Error('请填写人工修正说明。')
  const rows = editedDetailRows(input, edits)
  if (input.footerRows) rows.push([...input.rows[input.rows.length - 1]])
  return {
    ...resultVersion(input, 'cleaning', rows, 'cleaning', { ...manualCorrectionConfig, edits }, reason),
    label: '人工修正结果 · ' + input.sheetName,
    sourceRows: [...input.sourceRows],
    footerRows: input.footerRows,
  }
}

/** 将清洗输出保存为新的结果版本。 */
export function cleanVersion(
  input: DataVersion,
  config: CleaningConfig,
  edits: CellEdit[],
  reason: string
): DataVersion {
  const rows = editedDetailRows(input, edits)
  if (
    !Number.isInteger(config.trimColumn) ||
    config.trimColumn < -1 ||
    config.trimColumn >= rows[0].length
  ) {
    throw new Error('请选择有效的清洗列。')
  }
  if (edits.length && !reason.trim()) throw new Error('请填写人工修正说明。')
  const seen = new Set<string>()
  const sourceRows: number[] = []
  const output: Cell[][] = [rows[0] ?? []]
  rows.slice(1).forEach(/* 逐条对照清洗结果与原始行位置，记录新版本的来源。 */ (row, index) => {
    const normalized = row.map(/* 转换 行 中的每一项，按列等于trimColumn且typeof cell等于“string”选择对应结果。 */ (cell, column) =>
      column === config.trimColumn && typeof cell === 'string' ? cell.replace(/^ +| +$/g, '') : cell
    )
    const key = JSON.stringify(normalized)
    if (config.deduplicate && seen.has(key)) return
    seen.add(key)
    output.push(normalized)
    sourceRows.push(input.sourceRows[index])
  })
  const result = resultVersion(
    input,
    'cleaning',
    output,
    'cleaning',
    { ...config, edits },
    reason || '按已确认规则清洗'
  )
  return { ...result, sourceRows }
}
