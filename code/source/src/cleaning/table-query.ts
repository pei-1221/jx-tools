import type { DataVersion } from '../domain/project.ts'
import { dataRows } from '../domain/project.ts'
import type { Cell, ExportDates } from '../domain/spreadsheet.ts'
import { checkTableShape, limits } from '../domain/resource-limits.ts'
import { checkDecisions, resolveReviewRows, rowKey, convertColumn, deduplicate, validReview } from './query-review.ts'
import type { Decision, Review } from './query-review.ts'
import { runCleaning } from './engine.ts'
import { validateCleaningSteps } from './validation.ts'
import type { CleaningStep } from './types.ts'
import { DecimalSum } from './decimal-sum.ts'
import { compileFormula } from './arithmetic.ts'

import { columnFilterValues } from './filter-values.ts'
import { withSheetHeader } from './sheet-header.ts'
import { calendarKey, type CalendarGroup } from './calendar-group.ts'
import { addDateOffset } from './date-offset.ts'
import { appendWorksheet, carryDateCells } from './append-worksheet.ts'
import { matchWorksheet } from './match-worksheet.ts'
import { delimiters, splitColumn } from './split-column.ts'

export const queryLabels = {
  dateOffset:'日期加减',saved:'已保存的清洗规则',collapseSpaces:'合并连续空格',removeSpaces:'删除全部空格',invisible:'清除不可见字符',
  upper:'转为大写',lower:'转为小写',halfWidth:'转为半角',fullWidth:'转为全角',
  keepColumns:'选择保留列',orderColumns:'调整列顺序',
  split:'拆分列',fillDown:'向下填充',fillUp:'向上填充',fillValue:'填入指定值',
  percent:'百分比转数值',time:'统一时间格式',removeTailRows:'删除末尾行',removeEmptyRows:'删除完全空白行',markDuplicates:'标记重复记录',
  formatPhone:'整理手机号',formatCertificate:'整理证件号',formatEmail:'整理邮箱',manual:'修正单元格',
  required:'检查必填',phone:'检查手机号',certificate:'检查身份证号',email:'检查邮箱',rename:'修改列名',filter: '筛选', sort: '排序', trim: '去除首尾空格', replace: '替换值', type: '转换类型',
  distinct: '按此列去重', combine: '合并列', unique: '组合去重', formula: '计算列',
  group: '分组汇总', tables: '合并表', amount:'去除金额单位', number:'文本转数字', round:'四舍五入', date:'统一日期格式',
} as const
export type Action = keyof typeof queryLabels
export type Query = {
  sheetHeaderIndex?:number
  calendarGroup?:CalendarGroup
  filterValues?:string[]; filterDisplay?:boolean
  matchOutputs?: [string, string][]
  additionalMatchPairs?: [string, string][]
  keepOriginal?:boolean; outputNames?:string[]
  rules?:CleaningStep[]; review?: boolean; decisions?: Decision[]; keepRows?: {key:string;id:number;groupKey?:string}[]
  action: Action; columns: string[]; mode: string; value: string; target: string; extra: string; sheet: string
}
export type Grid = { groupKeys?: (string | null)[]; dateCells?:DataVersion['dateCells']; sourceColumns?:number[]; rows: Cell[][]; sourceRows: number[]; headers: string[] }

/** 按输入行列定位本步引用的日期；相同数值的金额或编号不会继承日期格式。 */
function selectedDates(grid:Grid, columns:number[]) {
  const selected = new Set(columns)
  const cells = new Map<number,ExportDates['cells'][number]>()
  for (const cell of grid.dateCells ?? []) {
    const [row,col] = cell
    if (selected.has(col)) cells.set(row*limits.columns+col,cell)
  }
  return cells
}

/** 为同名及空白表头分配可稳定引用的名称，保留原表头用于导出。 */
export function gridOf(data: DataVersion): Grid {
  const rows = dataRows(data)
  const headers=columnNames(rows[0]??[])
  const config = data.operation?.config as {sourceColumns?:unknown;groupKeys?:unknown} | undefined
  const mapping = config?.sourceColumns
  const valid = Array.isArray(mapping) && mapping.length === headers.length &&
    mapping.every(/* 验证来源列号有效或明确标为派生列。 */ c => Number.isInteger(c) && c >= -1 && c < limits.columns)
  const keys = config?.groupKeys
  if (keys !== undefined && (!Array.isArray(keys) || keys.length !== rows.length-1 ||
    !keys.every(/* 导入历史结果时校验派生行的分组标识。 */ key=>key === null || typeof key === 'string')))
    throw new Error('保存的结果与分组记录不一致，请核对项目。')
  return { ...(keys && {groupKeys:keys as (string|null)[]}), ...(data.dateCells && {dateCells:data.dateCells}), ...(valid ? {sourceColumns:mapping as number[]} : {}), rows, headers, sourceRows: data.sourceRows.slice(0, rows.length - 1) }
}

/** 为原始及改名后的表头生成一致的引用名称。 */
function columnNames(head:Cell[]) {
  const used = new Set<string>()
  return head.map(/* 为空白和重复表头生成可引用的列名。 */ (cell, i) => {
    const base = String(cell ?? '') || '第 ' + (i + 1) + ' 列'
    let name = base, suffix = 1
    while (used.has(name)) name = base + ' (' + (++suffix) + ')'
    used.add(name)
    return name
  })
}

/** 使用来源行号标记不能安全转换的值，整步失败时保留上个版本。 */
function atRow<T>(index: number, fn: () => T): T {
  try { return fn() } catch (cause) {
    throw new Error('第 ' + (index + 2) + ' 行：' + (cause instanceof Error ? cause.message : '数据无效'), {cause})
  }
}

/** 预览和项目重放共用删除行数校验，拒绝无效输入和超出范围的行数。 */
function tailCount(value: string, available: number) {
  if (!available) throw new Error('当前没有可删除的数据行。')
  const count = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(count) || count < 1 || count > available)
    throw new Error('删除行数须为 1 至 ' + available + ' 的整数。')
  return count
}

/** 在完整数据上执行一步，结构变换沿用项目原有的行列及容量限制。 */
export function applyQuery(grid: Grid, q: Query, sources: DataVersion[], date1904: boolean, review?:Review, verifyDecisions = false): Grid {
  const resolved = resolveReviewRows(grid,q)
  if (verifyDecisions && resolved === q) checkDecisions(grid,q)
  const result = executeQuery(grid,resolved,sources,date1904,review)
  // 显式生成格式映射的步骤已完成行列定位，其余步骤沿用仍有效的原单元格格式。
  if (!grid.dateCells?.length || result === grid || (result.dateCells && result.dateCells !== grid.dateCells)) return result
  return {...result,dateCells:carryDateCells(grid,result,q)}
}

/** 执行清洗计算；外部工作簿的日期位置由调用方随结果更新。 */
function executeQuery(grid: Grid, q: Query, sources: DataVersion[], date1904:boolean, review?:Review): Grid {
  const { headers, rows, sourceRows } = grid
  const data = rows.slice(1), head = rows[0] ?? []
  const columns = q.columns.map(/* 解析步骤引用的列并提示缺失字段。 */ name => {
    const index = headers.indexOf(name)
    if (index < 0) throw new Error('找不到列「' + name + '」。')
    return index
  })
  if (!headers.length) throw new Error('工作表缺少表头。')
  const c = columns[0]
  const first = /* 读取当前步骤的首个处理字段。 */ (r: Cell[]) => r[c] ?? null
  const key = /* 生成带类型的复合字段键。 */ (r: Cell[]) => JSON.stringify(columns.map(/* 按选定列序取出复合键各值。 */ i => r[i] ?? null))
  const indices = data.map(/* 生成可重排的数据行索引。 */ (_, i) => i)
  /** 按结果顺序同步重排数据及行标识。 */
  function select(order: number[]): Grid {
    return { ...grid, rows: [head, ...order.map(/* 选取新位置对应的记录。 */ i => data[i])], sourceRows: order.map(/* 同步保留原表行号。 */ i => sourceRows[i]), ...(grid.groupKeys && {groupKeys:order.map(/* 同步保留原分组身份。 */ i=>grid.groupKeys![i])}) }
  }
  /** 校验新列名和容量后逐行生成结果。 */
  function append(name: string, calc: (row: Cell[], sheetRow:number) => Cell): Grid {
    const title = name.trim()
    if (!title || headers.includes(title)) throw new Error('请填写未使用的新列名。')
    checkTableShape(rows.length, headers.length + 1, '结果')
    return { groupKeys:grid.groupKeys, sourceColumns:[...(grid.sourceColumns ?? headers.map(/* 保留原字段的来源列号。 */ (_,i)=>i)),-1], headers: [...headers, title], sourceRows, rows: [[...head, title], ...data.map(/* 为当前数据行附加计算出的字段。 */ (row, i) => {
      const value = atRow(i, /* 将单行计算异常关联到原输入位置。 */ () => calc(row,i+1))
      if (typeof value === 'string' && value.length > limits.textLength) throw new Error('合并内容超过单元格长度上限。')
      return [...Array.from({ length: headers.length }, /* 将长度不足的行补齐到原表宽度。 */ (_, j) => row[j] ?? null), value]
    })] }
  }
  if (q.action === 'keepColumns' || q.action === 'orderColumns') {
    const selected = new Set(columns)
    if (!selected.size) throw new Error('请至少保留一列。')
    if (selected.size !== columns.length) throw new Error('列不能重复。')
    if (q.action === 'orderColumns' && columns.length !== headers.length)
      throw new Error('列数已变化，请重新设置列顺序。')
    const order = q.action === 'keepColumns' ? columns.slice().sort(/* 保留列时沿用原来的列序。 */ (a,b) => a-b) : columns
    if (order.length === headers.length && order.every(/* 判断所选列序是否与原表相同。 */ (column,i) => column === i)) return grid
    const nextHead = order.map(/* 依目标列序生成新表头。 */ c => head[c] ?? null)
    const resolved = columnNames(nextHead)
    const ambiguous = order.find(/* 识别调整列序后变得含糊的表头。 */ (c,i) => resolved[i] !== headers[c])
    if (ambiguous !== undefined)
      throw new Error('请先为「' + headers[ambiguous] + '」设置唯一列名，以免空白或重名表头指向其他列。')
    const positions = new Map(order.map(/* 将删除或移动前的列号对应到新位置。 */ (column,i) => [column,i]))
    const dateCells: NonNullable<Grid['dateCells']> = []
    for (const [r,c,format,text] of grid.dateCells ?? []) {
      const to = positions.get(c)
      if (to !== undefined) dateCells.push([r,to,format,text])
    }
    return {groupKeys:grid.groupKeys, headers:resolved, rows:[nextHead,...data.map(/* 按指定列序重新排列每条记录。 */ row => order.map(/* 读取目标位置的原单元格。 */ c => row[c] ?? null))],
      sourceRows, sourceColumns:order.map(/* 同步更新结果列对应的原表位置。 */ c => grid.sourceColumns?.[c] ?? c), dateCells}
  }
  if (q.action === 'saved') {
    const result=runCleaning({rows,sourceRows,date1904},q.rules??[],true)
    return {...grid, groupKeys:undefined, ...(grid.sourceColumns && {sourceColumns:result.rows[0].map(/* 恢复旧规则输出字段的来源映射。 */ (_,i)=>grid.sourceColumns?.[i] ?? -1)}),headers:columnNames(result.rows[0]),rows:result.rows,sourceRows:result.sourceRows}
  }
  if (q.action === 'formula') return append(q.target, compileFormula(q.value, headers))
  if (q.action === 'tables') {
    const source = sources.find(/* 按步骤保存的编号选择另一张表。 */ s => s.id === q.sheet)
    if (!source) throw new Error('请选择项目中的另一张工作表。')
    const other = gridOf(withSheetHeader(source,q.sheetHeaderIndex??0))
    if (q.mode === 'append') return appendWorksheet(grid,other,source,date1904)
    return matchWorksheet(grid, other, q, source.date1904, date1904, review)
  }
  if (q.action === 'removeTailRows') {
    const end = rows.length - tailCount(q.value, data.length)
    return { ...grid, rows: rows.slice(0, end), groupKeys:grid.groupKeys?.slice(0,end-1), sourceRows: sourceRows.slice(0, end - 1),
      dateCells: grid.dateCells?.filter(/* 去除已删除末尾行的日期格式。 */ ([row]) => row < end) }
  }
  if (q.action === 'removeEmptyRows') return select(indices.filter(/* 保留至少有一个非空字段的行。 */ i=>data[i].some(/* 识别使本行不为空的实际值。 */ value=>value!=null && value!=='')))
  if (!columns.length) throw new Error('请选择处理列。')
  if (q.action === 'combine' || q.action === 'unique') {
    if (columns.length < 2) throw new Error('请至少选择两列。')
  }
  switch (q.action) {
    case 'dateOffset': {
      const output = addDateOffset(grid,q,c,date1904,review)
      const headers = columnNames(output.rows[0])
      if (headers[c+1] !== q.target.trim()) throw new Error('结果列名与已有字段冲突。')
      return {...output,headers}
    }
    case 'split': {
      const output = splitColumn(grid,q,c)
      // 位置变化后，空白及重名表头的引用与重新打开项目时保持一致。
      const resolved = columnNames(output.rows[0])
      const start = c + Number(q.keepOriginal !== false)
      const count = resolved.length - headers.length + Number(q.keepOriginal === false)
      if (resolved.slice(start,start+count).some(/* 检查拆分后的新列名是否发生冲突。 */ (name,i)=>name!==output.headers[start+i]))
        throw new Error('结果列名与已有字段冲突。')
      return {...output,headers:resolved}
    }
    case 'fillDown':
    case 'fillUp':
    case 'fillValue': {
      const fixed = q.action === 'fillValue'
      if (fixed && !q.value.trim()) throw new Error('请输入填充值。')
      if (fixed && q.value.length > limits.textLength) throw new Error('填充值超过单元格长度上限。')
      const output = rows.slice()
      const upward = q.action === 'fillUp'
      const dates = selectedDates(grid,[c])
      const dateCells = [...(grid.dateCells ?? [])]
      let donorRow = 0
      let donor: Cell = fixed ? q.value : null
      // 按当前表格顺序跨页查找来源，遇到第一个可用值之前保留原样。
      for (let i = upward ? rows.length - 1 : 1; i > 0 && i < rows.length; i += upward ? -1 : 1) {
        const value = rows[i][c]
        const empty = value == null || (typeof value === 'string' && !value.trim())
        if (!empty) {
          if (!fixed) { donor = value; donorRow = i }
        } else if (donor !== null) {
          output[i] = rows[i].slice()
          output[i][c] = donor
          const sourceDate = dates.get(donorRow*limits.columns+c)
          if (sourceDate) dateCells.push([i,c,sourceDate[2],sourceDate[3]])
        }
      }
      return { ...grid, rows: output, ...(dateCells.length && {dateCells}) }
    }
    case 'markDuplicates': {
      const counts=new Map<string,number>()
      data.forEach(/* 累计相同字段组合出现的次数。 */ row=>counts.set(key(row),(counts.get(key(row))??0)+1))
      return append(q.target,/* 为出现多次的记录写入重复标记。 */ row=>counts.get(key(row))!>1?'重复':'')
    }
    case 'combine': {
      const dates = selectedDates(grid,columns)
      return append(q.target,/* 合并时优先使用原表的日期显示格式。 */ (row,r) => columns.map(/* 为当前字段取日期文本、原值或空串。 */ c => dates.get(r*limits.columns+c)?.[3] ?? row[c] ?? '').join(q.value))
    }
    case 'sort': {
      const collator = new Intl.Collator('zh-CN', {numeric:true})
      return select(indices.sort(/* 对数字按值排序、对文本按本地规则排序。 */ (i, j) => {
        const a = first(data[i]), b = first(data[j])
        const comparison = typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a ?? ''), String(b ?? ''))
        return q.mode === 'desc' ? -comparison : comparison
      }))
    }
    case 'filter': {
      // 旧项目的单值筛选继续按原始值重放。新步骤按表格中的显示值匹配。
      const values = q.filterDisplay || q.filterValues ? columnFilterValues(grid,c) : data.map(/* 为旧式筛选提取原始单元格文本。 */ r=>String(first(r) ?? ''))
      const selected = q.filterValues && new Set(q.filterValues)
      if (selected && !selected.size) throw new Error('请至少选择一个筛选值。')
      if ((q.filterDisplay || q.mode === 'notContains') && ['contains','notContains'].includes(q.mode) && !q.value)
        throw new Error('请输入筛选文字。')
      return select(indices.filter(/* 按所选筛选条件决定保留哪些记录。 */ i => {
        const value = values[i]
        switch (q.mode) {
          case 'equals': return selected ? selected.has(value) : value === q.value
          case 'empty': return !value.trim()
          case 'notEmpty': return !!value.trim()
          case 'contains': return value.includes(q.value)
          case 'notContains': return !value.includes(q.value)
          default: throw new Error('筛选方式无效。')
        }
      }))
    }
    case 'unique': case 'distinct': {
      return deduplicate(grid,columns,q,review)
    }
    case 'rename': {
      const title=q.target.trim()
      if (!title || headers.some(/* 检查新名称与可引用列名是否冲突。 */ (h,i)=>i!==c&&h===title) || head.some(/* 检查新名称与原表头是否冲突。 */ (h,i)=>i!==c&&String(h??'').trim()===title))
        throw new Error('请填写唯一的列名。')
      const titles=[...head]
      titles[c]=title
      return {...grid,headers:columnNames(titles),rows:[titles,...data]}
    }
    case 'group': {
      const valueIndex = headers.indexOf(q.value)
      if (q.mode === 'sum' && valueIndex < 0) throw new Error('请选择求和字段。')
      const label = q.target.trim()
      if (!label || q.columns.includes(label)) throw new Error('请填写未占用的汇总列名。')
      const dates = selectedDates(grid,columns)
      const dateCells:ExportDates['cells'] = []
      const calendar=q.calendarGroup
      const dateIndex=calendar ? headers.indexOf(calendar.column) : -1
      const dimension=columns.indexOf(dateIndex)
      if (calendar && dimension<0) throw new Error('日期字段必须属于分组依据。')
      const decisions=new Map(q.decisions?.map(/* 按行定位日期分组的人工核对决定。 */ d=>[d.id,d]))
      const groups = new Map<string, Cell[]>()
      const sums = new Map<string, DecimalSum>()
      data.forEach(/* 按当前分组维度归集每笔明细。 */ (row, i) => {
        const values=columns.map(/* 读取本条明细的分组维度。 */ c=>row[c]??null)
        let bucket:ReturnType<typeof calendarKey>=null
        let kept=false
        if (calendar) {
          const original=values[dimension], rowId=rowKey(grid,i+1)
          const choice=decisions.get(rowId)
          const applies=choice && choice.original===original
          try {
            if (applies && choice.value===undefined) kept=true
            else {
              bucket=calendarKey(applies ? choice.value! : original,calendar.unit,date1904,dates.get((i+1)*limits.columns+dateIndex)?.[2])
              values[dimension]=bucket?.serial??null
            }
          } catch (cause) {
            const reason=cause instanceof Error ? cause.message : '日期无效'
            if (!q.review || applies) throw new Error('第 '+(rowId>0?rowId:i+2)+' 行：'+reason,{cause})
            review?.issues.push({row:i+1,column:dateIndex,id:rowId,original,reason})
            kept=true
          }
        }
        // 未修正的原值单独分组，不能与同数值的有效日期合并。
        const id = JSON.stringify([kept,values])
        let output = groups.get(id)
        if (!output) {
          output = [...values, 0]
          groups.set(id,output)
          if (q.mode === 'sum') sums.set(id,new DecimalSum())
          // 每组按首条记录提供键值及显示格式，汇总列始终是数值。
          columns.forEach(/* 保留该组首笔明细的日期显示格式。 */ (c,dest) => {
            if (dest===dimension && bucket) {
              dateCells.push([groups.size,dest,bucket.format,bucket.text])
              return
            }
            const date = dates.get((i+1)*limits.columns+c)
            if (date) dateCells.push([groups.size,dest,date[2],date[3]])
          })
        }
        if (q.mode === 'sum') atRow(i, /* 将本行金额精确计入对应组。 */ () => sums.get(id)!.add(row[valueIndex]))
        else output[columns.length] = Number(output[columns.length]) + 1
      })
      for (const [id,sum] of sums) groups.get(id)![columns.length] = sum.value()
      const names = [...q.columns,label]
      checkTableShape(groups.size + 1, names.length, '汇总结果')
      return { ...((calendar || grid.dateCells?.length) && {dateCells}), groupKeys:Array.from(groups.keys(),/* 由维度名称、日期粒度及键值标识分组。 */ id=>JSON.stringify([q.columns,calendar?.column,calendar?.unit,id])), sourceColumns:names.map(/* 将汇总结果的字段标记为派生字段。 */ ()=>-1), headers:names, rows:[names, ...groups.values()], sourceRows:Array(groups.size).fill(0) }
    }
    case 'required': case 'phone': case 'certificate': case 'email':
    case 'amount': case 'number': case 'round': case 'date':
    case 'collapseSpaces': case 'removeSpaces': case 'invisible': case 'manual':
    case 'upper': case 'lower': case 'halfWidth': case 'fullWidth': case 'time': case 'percent':
    case 'formatPhone': case 'formatCertificate': case 'formatEmail':
    case 'trim': case 'replace': case 'type': {
      if (q.action === 'replace' && !q.value) throw new Error('请填写要查找的文字。')
      return convertColumn(grid,q,c,date1904,review)
    }
  }
}

/** 从历史结果读取工作台自己的步骤，旧版清洗计划由原工作区恢复。 */
export function queryHistory(result?: DataVersion): Query[] | undefined {
  const config = result?.operation?.config as {tableSteps?: Query[]} | undefined
  if (!Array.isArray(config?.tableSteps)) return undefined
  return config.tableSteps
}

/** 重放时校验每一步的引用和选项，拒绝残缺的历史配置。 */
export function replayQuery(source: DataVersion, plan: Query[], sources: DataVersion[], verifyDecisions = false): Grid {
  if (plan.length > 40) throw new Error('每个版本最多 40 步。')
  validateQueryPlan(plan)
  return plan.reduce(/* 按顺序重放并在出错时报告具体步骤。 */ (grid, step, i) => {
    try {
      return applyQuery(grid, step, sources, source.date1904, undefined, verifyDecisions)
    }
    catch (cause) {
      throw new Error('第 ' + (i+1) + ' 步「' + queryLabels[step.action] + '」：' +
        (cause instanceof Error ? cause.message : '无法执行'), {cause})
    }
  }, gridOf(source))
}

/** 恢复本地项目时拒绝未知操作、缺失字段和无效模式。 */
export function validateQueryPlan(plan: unknown): asserts plan is Query[] {
  if (!Array.isArray(plan) || plan.length > 40) throw new Error('清洗步骤格式无效。')
  const modes: Record<string,string[]> = {
    split:Object.keys(delimiters), round:['0','1','2','3','4','5','6'], date:['YYYY-MM-DD','YYYY/MM/DD','YYYY年MM月DD日'],
    time:['HH:mm:ss','HH:mm'],formatPhone:['local','international','generic'],formatCertificate:['cn','generic'],
    type:['text','number','date'], sort:['asc','desc'], filter:['equals','contains','notContains','empty','notEmpty'],dateOffset:['add','subtract'],
    group:['sum','count'], tables:['append','match'],
  }
  for (const step of plan) {
    if (step?.action === 'removeTailRows') tailCount(step.value, limits.dataRows)
    if (step?.sheetHeaderIndex!==undefined && (step.action!=='tables' || !Number.isSafeInteger(step.sheetHeaderIndex) ||
        step.sheetHeaderIndex<0 || step.sheetHeaderIndex>limits.dataRows)) throw new Error('关联表的表头行无效。')
    if (step?.calendarGroup !== undefined && (step.action!=='group' || !step.calendarGroup ||
        !['day','month'].includes(step.calendarGroup.unit) || typeof step.calendarGroup.column!=='string' ||
        !Array.isArray(step.columns) || !step.columns.includes(step.calendarGroup.column))) throw new Error('日期分组粒度无效。')
    if (step?.filterDisplay !== undefined && (step.action !== 'filter' || typeof step.filterDisplay !== 'boolean'))
      throw new Error('筛选显示方式无效。')
    if (step?.filterValues !== undefined && (step.action !== 'filter' || step.mode !== 'equals' ||
        !Array.isArray(step.filterValues) || !step.filterValues.length || step.filterValues.length > limits.dataRows ||
        !step.filterValues.every(/* 检查筛选候选值为长度合规的文本。 */ (v:unknown)=>typeof v === 'string' && v.length <= limits.textLength)))
      throw new Error('筛选值配置无效。')
    if (step?.action === 'dateOffset' && (step.columns?.length !== 1 || !/^\d+$/.test(step.value) || !Number.isSafeInteger(Number(step.value))))
      throw new Error('日期加减配置无效。')
    if (step?.action === 'split' && (
      (step.keepOriginal !== undefined && typeof step.keepOriginal !== 'boolean') ||
      (step.outputNames !== undefined && (!Array.isArray(step.outputNames) || step.outputNames.length > limits.columns ||
        !step.outputNames.every(/* 校验拆分结果列名非空且长度有效。 */ (name:unknown) => typeof name === 'string' && !!name.trim() && name.length <= limits.textLength))) ||
      step.columns?.length !== 1)) throw new Error('已保存的拆分列配置无效。')
    if (step?.matchOutputs !== undefined && (step.action !== 'tables' || step.mode !== 'match' ||
        !Array.isArray(step.matchOutputs) || !step.matchOutputs.length || step.matchOutputs.length > limits.columns ||
        !step.matchOutputs.every(/* 检查带入字段与结果别名是否成对。 */ (pair:unknown) => Array.isArray(pair) && pair.length === 2 &&
          pair.every(/* 限制带入字段名和别名的长度。 */ name => typeof name === 'string' && name.length <= limits.textLength))))
      throw new Error('带入字段配置无效。')
    if (step?.additionalMatchPairs !== undefined && (step.action !== 'tables' || step.mode !== 'match' ||
        !Array.isArray(step.additionalMatchPairs) || step.additionalMatchPairs.length >= limits.columns ||
        !step.additionalMatchPairs.every(/* 校验附加匹配条件包含两侧字段。 */ (pair:unknown) => Array.isArray(pair) && pair.length === 2 &&
          pair.every(/* 限制匹配字段名的类型和长度。 */ name => typeof name === 'string' && name.length <= limits.textLength))))
      throw new Error('已保存的匹配条件无效。')
    if ((step?.action === 'keepColumns' || step?.action === 'orderColumns') &&
        (!Array.isArray(step.columns) || !step.columns.length || new Set(step.columns).size !== step.columns.length))
      throw new Error('已保存的列选择或顺序无效。')
    if(step?.action==='saved')validateCleaningSteps(step.rules,limits.columns,limits.dataRows)
    if (!step || typeof step.action !== 'string' || !Object.hasOwn(queryLabels,step.action) ||
        !validReview(step) || !Array.isArray(step.columns) || step.columns.length > limits.columns ||
        !step.columns.every(/* 检查持久化步骤的列名类型。 */ (c:unknown) => typeof c === 'string') ||
        ![step.value,step.mode,step.extra,step.target,step.sheet].every(/* 检查步骤的参数均为文本。 */ v => typeof v === 'string') ||
        (modes[step.action] && !modes[step.action].includes(step.mode))) throw new Error('已保存的清洗步骤无效。')
  }
}
