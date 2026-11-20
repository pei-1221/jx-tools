import type { DataVersion } from '../domain/project.ts'
import { dataRows } from '../domain/project.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import { checkTableShape, limits } from '../domain/resource-limits.ts'
import type { CleaningStep } from './types.ts'
import { convertCell } from './conversions.ts'
import { compileFormula, numeric } from './arithmetic.ts'

export const queryLabels = {
  filter: '筛选', sort: '排序', trim: '去除首尾空格', replace: '替换值', type: '转换类型',
  distinct: '按此列去重', combine: '合并列', unique: '组合去重', formula: '计算列',
  group: '分组汇总', tables: '合并表', amount:'去除金额单位', number:'文本转数字', round:'四舍五入', date:'统一日期格式',
} as const
export type Action = keyof typeof queryLabels
export type Query = {
  action: Action; columns: string[]; mode: string; value: string; target: string; extra: string; sheet: string
}
export type Grid = { rows: Cell[][]; sourceRows: number[]; headers: string[] }

/** 为同名及空白表头分配可稳定引用的名称，保留原表头用于导出。 */
export function gridOf(data: DataVersion): Grid {
  const rows = dataRows(data)
  const used = new Set<string>()
  const headers = (rows[0] ?? []).map((cell, i) => {
    const base = String(cell ?? '') || '第 ' + (i + 1) + ' 列'
    let name = base, suffix = 1
    while (used.has(name)) name = base + ' (' + (++suffix) + ')'
    used.add(name)
    return name
  })
  return { rows, headers, sourceRows: data.sourceRows.slice(0, rows.length - 1) }
}

/** 使用来源行号标记不能安全转换的值，整步失败时保留上个版本。 */
function atRow<T>(index: number, fn: () => T): T {
  try { return fn() } catch (cause) {
    throw new Error('第 ' + (index + 2) + ' 行：' + (cause instanceof Error ? cause.message : '数据无效'), {cause})
  }
}

/** 在完整数据上执行一步，结构变换沿用项目原有的行列及容量限制。 */
export function applyQuery(grid: Grid, q: Query, sources: DataVersion[], date1904: boolean): Grid {
  const { headers, rows, sourceRows } = grid
  const data = rows.slice(1), head = rows[0] ?? []
  const columns = q.columns.map(name => {
    const index = headers.indexOf(name)
    if (index < 0) throw new Error('找不到列「' + name + '」。')
    return index
  })
  if (!headers.length) throw new Error('工作表缺少表头。')
  const c = columns[0]
  const first = (r: Cell[]) => r[c] ?? null
  const key = (r: Cell[]) => JSON.stringify(columns.map(i => r[i] ?? null))
  const indices = data.map((_, i) => i)
  function select(order: number[]): Grid {
    return { headers, rows: [head, ...order.map(i => data[i])], sourceRows: order.map(i => sourceRows[i]) }
  }
  function append(name: string, calc: (row: Cell[]) => Cell): Grid {
    const title = name.trim()
    if (!title || headers.includes(title)) throw new Error('请填写未使用的新列名。')
    checkTableShape(rows.length, headers.length + 1, '结果')
    return { headers: [...headers, title], sourceRows, rows: [[...head, title], ...data.map((row, i) => {
      const value = atRow(i, () => calc(row))
      if (typeof value === 'string' && value.length > limits.textLength) throw new Error('合并内容超过单元格长度上限。')
      return [...Array.from({ length: headers.length }, (_, j) => row[j] ?? null), value]
    })] }
  }
  if (q.action === 'formula') return append(q.target, compileFormula(q.value, headers))
  if (q.action === 'tables') {
    const source = sources.find(s => s.id === q.sheet)
    if (!source) throw new Error('请选择项目中的另一张工作表。')
    const other = gridOf(source)
    if (q.mode === 'append') {
      const order = headers.map(h => other.headers.indexOf(h))
      if (order.includes(-1) || headers.length !== other.headers.length) throw new Error('追加时两张表的字段名必须一致，排列顺序可以不同。')
      checkTableShape(rows.length + other.rows.length - 1, headers.length, '追加结果')
      const added = other.rows.slice(1).map(row => order.map(i => row[i] ?? null))
      return { headers, rows: [...rows, ...added], sourceRows: [...sourceRows, ...added.map(() => 0)] }
    }
    const match = other.headers.indexOf(q.value), field = other.headers.indexOf(q.extra)
    if (c === undefined || match < 0 || field < 0) throw new Error('请选择两表匹配列和带入列。')
    const lookup = new Map<Cell, Cell>()
    for (const row of other.rows.slice(1)) {
      const id = row[match]
      if (id == null || id === '') continue
      if (lookup.has(id)) throw new Error('匹配表的键有重复：' + id)
      lookup.set(id, row[field] ?? null)
    }
    return append(q.target, row => lookup.get(first(row)) ?? null)
  }
  if (!columns.length) throw new Error('请选择处理列。')
  if (q.action === 'combine' || q.action === 'unique') {
    if (columns.length < 2) throw new Error('请至少选择两列。')
  }
  switch (q.action) {
    case 'combine': return append(q.target, row => columns.map(i => row[i] ?? '').join(q.value))
    case 'sort': {
      const collator = new Intl.Collator('zh-CN', {numeric:true})
      return select(indices.sort((i, j) => {
        const a = first(data[i]), b = first(data[j])
        const comparison = typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a ?? ''), String(b ?? ''))
        return q.mode === 'desc' ? -comparison : comparison
      }))
    }
    case 'filter':
      return select(indices.filter(i => {
        const cell = String(first(data[i]) ?? '')
        return q.mode === 'empty' ? !cell.trim() : q.mode === 'contains' ? cell.includes(q.value) : cell === q.value
      }))
    case 'unique': case 'distinct': {
      const seen = new Set<string>()
      return select(indices.filter(i => {
        const id = key(data[i])
        if (seen.has(id)) return false
        seen.add(id)
        return true
      }))
    }
    case 'group': {
      const valueIndex = headers.indexOf(q.value)
      if (q.mode === 'sum' && valueIndex < 0) throw new Error('请选择求和字段。')
      const label = q.target.trim()
      if (!label || q.columns.includes(label)) throw new Error('请填写未占用的汇总列名。')
      const groups = new Map<string, Cell[]>()
      data.forEach((row, i) => {
        const id = key(row)
        const output = groups.get(id) ?? [...columns.map(j => row[j] ?? null), 0]
        const total = Number(output[columns.length]) + (q.mode === 'count' ? 1 : atRow(i, () => numeric(row[valueIndex])))
        if (!Number.isFinite(total)) throw new Error('汇总结果超出数值范围。')
        output[columns.length] = total
        groups.set(id, output)
      })
      const names = [...q.columns, label]
      checkTableShape(groups.size + 1, names.length, '汇总结果')
      return { headers:names, rows:[names, ...groups.values()], sourceRows:Array(groups.size).fill(0) }
    }
    case 'amount': case 'number': case 'round': case 'date':
    case 'trim': case 'replace': case 'type': {
      if (q.action === 'replace' && !q.value) throw new Error('请填写要查找的文字。')
      const operation = q.action === 'type' ? q.mode === 'date' ? 'date' : 'number' : q.action
      const rule: CleaningStep = { id:'column', operation, columns:[c], value:q.action === 'amount' ? 'auto' : q.value, replacement:q.extra,
        digits:q.action === 'round' ? Number(q.mode) : undefined,
        dateTime:'preserve', format:q.action === 'date' ? q.mode : 'YYYY-MM-DD' }
      return { headers, sourceRows, rows:[head, ...data.map((row, i) => {
        const out = [...row], cell = first(row)
        out[c] = q.action === 'type' && q.mode === 'text' ? cell == null ? null : String(cell) : atRow(i, () => convertCell(cell,rule,date1904))
        return out
      })] }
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
export function replayQuery(source: DataVersion, plan: Query[], sources: DataVersion[]): Grid {
  if (plan.length > 40) throw new Error('每个版本最多 40 步。')
  validateQueryPlan(plan)
  return plan.reduce((grid, step) => applyQuery(grid, step, sources, source.date1904), gridOf(source))
}

/** 恢复本地项目时拒绝未知操作、缺失字段和无效模式。 */
export function validateQueryPlan(plan: unknown): asserts plan is Query[] {
  if (!Array.isArray(plan) || plan.length > 40) throw new Error('清洗步骤格式无效。')
  const modes: Record<string,string[]> = {
    round:['0','1','2','3','4','5','6'], date:['YYYY-MM-DD','YYYY/MM/DD','YYYY年MM月DD日'],
    type:['text','number','date'], sort:['asc','desc'], filter:['equals','contains','empty'],
    group:['sum','count'], tables:['append','match'],
  }
  for (const step of plan) {
    if (!step || typeof step.action !== 'string' || !Object.hasOwn(queryLabels,step.action) ||
        !Array.isArray(step.columns) || step.columns.length > limits.columns ||
        !step.columns.every((c:unknown) => typeof c === 'string') ||
        ![step.value,step.mode,step.extra,step.target,step.sheet].every(v => typeof v === 'string') ||
        (modes[step.action] && !modes[step.action].includes(step.mode))) throw new Error('已保存的清洗步骤无效。')
  }
}
