import { validateQueryPlan } from '../cleaning/table-query.ts'
import { validateCleaningSteps } from '../cleaning/validation.ts'
import { validateWorkspace } from './attendance-workbench/rules.ts'
import type { ProjectSnapshot } from './project.ts'

/** 检查值是否可作为对象记录读取。 */
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
/** 校验项目中保存的表格行。 */
function rows(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      /** 校验每一行的结构及宽度，避免恢复不规则的非法快照。 */
      (row) =>
        Array.isArray(row) &&
        row.every(
          /** 只接受项目支持的有限单元格类型。 */
          (cell) =>
            cell === null ||
            typeof cell === 'string' ||
            typeof cell === 'boolean' ||
            (typeof cell === 'number' && Number.isFinite(cell))
        )
    )
  )
}

/** 按格式版本核对来源文件、版本引用、模块绑定与计算配置，结构或引用异常时拒绝使用该项目。 */
export function validateProject(value: unknown): asserts value is ProjectSnapshot {
  if (
    !record(value) ||
    !(value.bytes instanceof Uint8Array) ||
    typeof value.fileName !== 'string' ||
    typeof value.sheetName !== 'string'
  )
    throw new Error('项目包内容无效。')
  if (value.version === 1) {
    if (value.cleaningSheet !== undefined && typeof value.cleaningSheet !== 'string')
      throw new Error('清洗步骤无效。')
    return
  }
  if (
    (value.version !== 2 && value.version !== 3 && value.version !== 4) ||
    typeof value.id !== 'string' ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 0 ||
    !Array.isArray(value.versions) ||
    !value.versions.length ||
    !record(value.modules)
  ) {
    throw new Error('项目版本或数据结构无效。')
  }
  if (value.tableColumnWidths !== undefined && (!record(value.tableColumnWidths) ||
    Object.values(value.tableColumnWidths).some(table => !record(table) ||
      Object.values(table).some(px => typeof px !== 'number' || !Number.isFinite(px) || px <= 0 || px > 10_000_000)))) {
    throw new Error('项目列宽无效。')
  }
  const sourceIds = new Set<string>()
  if (value.version === 3 || value.version === 4) {
    if (!Array.isArray(value.sources) || !value.sources.length)
      throw new Error('原始文件清单无效。')
    for (const source of value.sources) {
      if (
        !record(source) ||
        typeof source.id !== 'string' ||
        !source.id ||
        sourceIds.has(source.id) ||
        typeof source.fileName !== 'string' ||
        !(source.bytes instanceof Uint8Array)
      )
        throw new Error('原始文件清单无效。')
      sourceIds.add(source.id)
    }
  }
  const ids = new Set<string>()
  const versions = new Map<string, Record<string, unknown>>()
  for (const data of value.versions) {
    if (
      !record(data) ||
      typeof data.id !== 'string' ||
      ids.has(data.id) ||
      typeof data.label !== 'string' ||
      typeof data.sheetName !== 'string' ||
      typeof data.date1904 !== 'boolean' ||
      !rows(data.rows) ||
      !Array.isArray(data.sourceRows) ||
      data.sourceRows.length !== Math.max(0, (data.rows as unknown[]).length - 1) ||
      (data.footerRows !== undefined && data.footerRows !== 1) ||
      !data.sourceRows.every(/* 源行标记允许未知的零值，其他必须是有效的非负整数。 */ (row) => Number.isSafeInteger(row) && row >= 0) ||
      typeof data.kind !== 'string' || ![
        'source',
        'cleaning',
        'statistics',
        'chart',
        'attendance-detail',
        'attendance-summary',
      ].includes(data.kind) ||
      (data.parentId !== undefined &&
        (typeof data.parentId !== 'string' || !ids.has(data.parentId)))
    ) {
      throw new Error('数据版本或来源引用无效。')
    }
    if (
      (data.kind === 'source' && data.parentId !== undefined) ||
      (data.kind !== 'source' && typeof data.parentId !== 'string') ||
      (['statistics', 'chart', 'attendance-summary'].includes(String(data.kind)) &&
        (data.footerRows !== 1 || (data.rows as unknown[]).length < 2))
    )
      throw new Error('数据版本类型无效。')
    if (
      (value.version === 3 || value.version === 4) &&
      data.kind === 'source' &&
      (typeof data.sourceId !== 'string' || !sourceIds.has(data.sourceId))
    )
      throw new Error('数据版本的原始文件引用无效。')
    if (data.sheetStartRow!==undefined && (data.kind!=='source' || !Number.isSafeInteger(data.sheetStartRow) || Number(data.sheetStartRow)<1))
      throw new Error('工作表起始行无效。')
    if (data.cleaningHeaderIndex!==undefined && (data.kind!=='source' || !Number.isSafeInteger(data.cleaningHeaderIndex) ||
        Number(data.cleaningHeaderIndex)<0 || Number(data.cleaningHeaderIndex)>=(data.rows as unknown[][]).length))
      throw new Error('工作表表头行无效。')
    if(data.mergeOwnerId!==undefined && (typeof data.mergeOwnerId!=='string' || !sourceIds.has(data.mergeOwnerId) || data.kind!=='source'))
      throw new Error('追加工作表的主文件引用无效。')
    if(data.dateCells!==undefined && (!Array.isArray(data.dateCells) || data.dateCells.length>2_000_000 ||
      !data.dateCells.every(/* 验证项目中每项日期格式的坐标和值。 */ cell=>Array.isArray(cell) && cell.length===4 && Number.isInteger(cell[0]) && cell[0]>0 &&
        Number.isInteger(cell[1]) && cell[1]>=0 && typeof (data.rows as unknown[][])[cell[0]]?.[cell[1]]==='number' &&
        typeof cell[2]==='string' && typeof cell[3]==='string'))) throw new Error('追加工作表日期格式无效。')
    ids.add(data.id)
    versions.set(data.id, data)
    if (data.operation !== undefined) {
      const operation = data.operation
      if (!record(operation) || typeof operation.reason !== 'string' || typeof operation.module !== 'string' ||
          !['cleaning', 'attendance', 'statistics', 'chart'].includes(operation.module) ||
          !record(operation.config)) throw new Error('历史处理记录无效。')
      if (operation.config.headerIndex!==undefined) {
        const parent=versions.get(String(data.parentId))
        const index=operation.config.headerIndex
        if (data.kind!=='cleaning' || parent?.kind!=='source' || !Number.isSafeInteger(index) ||
            Number(index)<1 || Number(index)>=(parent.rows as unknown[][]).length)
          throw new Error('清洗表头来源无效。')
      }
      if (operation.config.tableSteps !== undefined) validateQueryPlan(operation.config.tableSteps)
      if (operation.config.pipeline !== undefined) {
        const parent = versions.get(String(data.parentId))
        if (!parent) throw new Error('历史步骤来源无效。')
        validateCleaningSteps(operation.config.pipeline, (parent.rows as unknown[][])[0]?.length ?? 0,
          (parent.rows as unknown[][]).length - 1 - Number(parent.footerRows ?? 0))
      }
    }
  }
  if (value.version === 4) {
    if (!Array.isArray(value.cleaningReviews)) throw new Error('核对记录清单无效。')
    const seenSources = new Set<string>()
    for (const review of value.cleaningReviews) {
      if (!record(review) || typeof review.sourceVersionId !== 'string' ||
          versions.get(review.sourceVersionId)?.kind !== 'source' || seenSources.has(review.sourceVersionId) ||
          !Array.isArray(review.entries)) throw new Error('核对记录来源无效。')
      seenSources.add(review.sourceVersionId)
      const keys = new Set<string>()
      for (const entry of review.entries) {
        if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' ||
            entry[0].length > 262144 || keys.has(entry[0]) ||
            !(entry[1] === null || typeof entry[1] === 'string')) throw new Error('核对记录内容无效。')
        keys.add(entry[0])
      }
    }
  }
  const tools = ['cleaning', 'statistics', 'chart', 'attendance']
  if (typeof value.lastTool !== 'string' || !tools.includes(value.lastTool)) throw new Error('模块标识无效。')
  for (const tool of tools) {
    const state = value.modules[tool]
    if (
      !record(state) ||
      typeof state.inputId !== 'string' ||
      (!ids.has(state.inputId) && !((value.version === 3 || value.version === 4) && state.inputId === '')) ||
      !record(state.config)
    ) {
      throw new Error('模块输入或配置无效。')
    }
    if (
      !state.inputId &&
      (state.resultId ||
        state.redoId ||
        state.detailId ||
        state.summaryId ||
        state.workbench ||
        state.calculated)
    )
      throw new Error('未导入模块不能包含处理结果。')
    const input = state.inputId ? versions.get(state.inputId)! : { rows: [] }
    const width = (input.rows as unknown[][])[0]?.length ?? 0
    for (const field of ['resultId', 'redoId', 'detailId', 'summaryId']) {
      if (
        state[field] !== undefined &&
        (typeof state[field] !== 'string' || !ids.has(state[field] as string))
      ) {
        throw new Error('模块结果引用无效。')
      }
      if (typeof state[field] === 'string') {
        const output = versions.get(state[field] as string)!
        const expected =
          field === 'detailId'
            ? 'attendance-detail'
            : field === 'summaryId'
              ? 'attendance-summary'
              : tool
        if (output.parentId !== state.inputId || output.kind !== expected)
          throw new Error('模块结果来源不匹配。')
      }
    }
    if (
      tool === 'cleaning' &&
      (!Number.isInteger(state.config.trimColumn) ||
        Number(state.config.trimColumn) < -1 ||
        Number(state.config.trimColumn) >= width ||
        typeof state.config.deduplicate !== 'boolean')
    )
      throw new Error('清洗配置无效。')
    if (tool === 'cleaning' && state.pipeline !== undefined) {
      const detailRows = (input.rows as unknown[][]).length - 1 - Number(input.footerRows ?? 0)
      validateCleaningSteps(state.pipeline, width, detailRows)
      for (const field of ['resultId', 'redoId']) {
        if (typeof state[field] !== 'string') continue
        const config = versions.get(state[field] as string)?.operation
        if (!record(config) || !record(config.config) || JSON.stringify(config.config.pipeline) !== JSON.stringify(state.pipeline)) throw new Error('清洗结果与步骤不一致。')
      }
    }
    if (tool === 'cleaning' && state.context !== undefined && state.context !== 'attendance')
      throw new Error('清洗来源标识无效。')
    if (tool === 'cleaning' && state.replayVersionId !== undefined) {
      const target = typeof state.replayVersionId === 'string' ? versions.get(state.replayVersionId) : undefined
      let origin = target
      while (origin?.kind === 'cleaning' && typeof origin.parentId === 'string')
        origin = versions.get(origin.parentId)
      if (!target || !origin || origin !== input || target.sheetName !== input.sheetName ||
          state.pipeline === undefined || state.resultId || state.redoId || state.draft || state.context)
        throw new Error('回退重做的版本或步骤无效。')
    }
    if (tool === 'cleaning' && state.draft !== undefined) {
      const draft = state.draft
      if (
        !record(draft) ||
        typeof draft.reason !== 'string' ||
        typeof draft.previewed !== 'boolean' ||
        !Array.isArray(draft.edits) ||
        !draft.edits.every(
          /** 逐项核验手工编辑的行列、值与范围。 */
          (edit) =>
            record(edit) &&
            Number.isInteger(edit.row) &&
            Number(edit.row) >= 1 &&
            Number(edit.row) < (input.rows as unknown[]).length - Number(input.footerRows ?? 0) &&
            Number.isInteger(edit.column) &&
            Number(edit.column) >= 0 &&
            Number(edit.column) < width &&
            typeof edit.value === 'string'
        ) ||
        (draft.previewed && (!width || (draft.edits.length > 0 && !draft.reason.trim())))
      ) {
        throw new Error('清洗修正草稿无效。')
      }
    }
    if (
      (tool === 'statistics' || tool === 'chart') &&
      (typeof state.config.group !== 'string' || typeof state.config.amount !== 'string')
    )
      throw new Error('统计配置无效。')
    if (tool === 'statistics' || tool === 'chart') {
      const config = state.config
      /** 检查列索引是否落在可用范围。 */
      const validColumn = (value: unknown) =>
        value === '' || (typeof value === 'string' && /^\d+$/.test(value) && Number(value) < width)
      if (
        !validColumn(config.group) ||
        !validColumn(config.amount) ||
        (state.resultId !== undefined &&
          (config.group === '' || config.amount === '' || config.group === config.amount))
      ) {
        throw new Error('统计字段配置无效。')
      }
    }
    if (tool === 'attendance') {
      if (state.workbench !== undefined) validateWorkspace(state.workbench)
      const config = state.config
      const mapping = config.mapping
      if (
        !record(mapping) ||
        typeof mapping.shape !== 'string' || !['punches', 'daily'].includes(mapping.shape) ||
        !['employee', 'date', 'stamp', 'arrival', 'departure'].every(
          /** 考勤列映射允许未选择的标记，已选择列须落在工作表内。 */
          (key) =>
            Number.isInteger(mapping[key]) &&
            Number(mapping[key]) >= -1 &&
            Number(mapping[key]) < width
        ) ||
        !['month', 'workdays', 'start', 'end', 'inFrom', 'inTo', 'outFrom', 'outTo', 'grace'].every(
          /** 检查每项是否满足“typeof config[key]等于“string””的记录。 */
          (key) => typeof config[key] === 'string'
        ) ||
        typeof state.calculated !== 'boolean' ||
        !record(state.choices) ||
        !Object.values(state.choices).every(/* 检查每项是否满足“choice等于“in”或choice等于“out””的记录。 */ (choice) => choice === 'in' || choice === 'out')
      )
        throw new Error('考勤配置无效。')
      if (!!state.detailId !== !!state.summaryId || (!state.calculated && !!state.detailId))
        throw new Error('考勤结果状态无效。')
    }
  }
}
