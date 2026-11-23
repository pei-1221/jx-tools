import type { DataVersion, Project } from '../domain/project.ts'
import type {Query} from './table-query.ts'
import { dataRows } from '../domain/project.ts'
import { replayQuery, queryHistory } from './table-query.ts'

export const sumPolicy = 'decimal-sum-v1'
export const formulaPolicy = 'exact-formula-v1'
type SumConfig = {formulaPolicy?:string; sumPolicy?:string; sumReview?:string; sourceColumns?:number[]}

/** 已标记待核对的结果仍可打开历史步骤。 */
export function sumReview(version?:DataVersion) {
  return (version?.operation?.config as SumConfig | undefined)?.sumReview
}

/** 汇总行的来源行号均为零，需用分组字段核对实际保留的是哪一组。 */
function groupKeys(steps:Query[], inherited:string[]) {
  let keys = inherited
  for (const step of steps) {
    if (step.action==='group') keys=step.columns
    else if (step.action==='rename') keys=keys.map(key=>key===step.columns[0]?step.target.trim():key)
    else if (step.action==='keepColumns') keys=keys.filter(key=>step.columns.includes(key))
    else if (step.action==='split' && step.keepOriginal===false) keys=keys.filter(key=>key!==step.columns[0])
  }
  return keys
}

/** 在后台从保存的父版本和步骤重算；成功后将整份结果与格式一起提交。 */
export function restoreCleaningSums(project:Project) {
  const versionsById = new Map<string,DataVersion>()
  const sources = project.versions.filter(v=>v.kind==='source')
  const keysById = new Map<string,string[]>()
  const changedRows = new Set<string>()
  let changed = false
  const versions = project.versions.map(version=>{
    const parent = versionsById.get(version.parentId ?? '')
    let next = version
    const plan = queryHistory(version)
    const keys = plan ? groupKeys(plan,keysById.get(version.parentId ?? '') ?? []) : []
    keysById.set(version.id,keys)
    const operation = version.operation
    const config = operation?.config as SumConfig | undefined
    const parentChanged = parent && changedRows.has(parent.id)
    const oldFormula = config?.formulaPolicy!==formulaPolicy && plan?.some(q=>q.action==='formula')
    if (version.kind==='cleaning' && parent && plan && operation &&
        (oldFormula || parentChanged || config?.sumReview || sumReview(parent) || (config?.sumPolicy!==sumPolicy && plan.some(q=>q.action==='group' && q.mode==='sum')))) {
      try {
        if (sumReview(parent)) throw new Error('上游版本有待核对的计算结果')
        const grid = replayQuery(parent,plan,sources,true)
        const saved = dataRows(version)
        const keyColumns = keys.map(key=>grid.headers.indexOf(key)).filter(col=>col>=0)
        if (saved.length !== grid.rows.length || grid.sourceRows.some((r,i)=>r!==version.sourceRows[i]) ||
            saved.some((row,i)=>keyColumns.some(c=>row[c]!==grid.rows[i][c])))
          throw new Error('重算后记录发生变化，请复核筛选与去重条件')
        if (saved.some((row,i)=>row.length!==grid.rows[i].length || row.some((v,c)=>v!==grid.rows[i][c])))
          changedRows.add(version.id)
        const newConfig = {...config,sourceColumns:grid.sourceColumns,sumPolicy,formulaPolicy}
        delete newConfig.sumReview
        next = {...version,rows:grid.rows,sourceRows:grid.sourceRows,dateCells:grid.dateCells,
          operation:{...operation,config:newConfig}}
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : '无法重算'
        if (message!==config?.sumReview)
          next = {...version,operation:{...operation,config:{...config,sumReview:message}}}
      }
    }
    versionsById.set(version.id,next)
    if (next!==version) changed=true
    return next
  })
  return {project:changed?{...project,versions}:project,changed}
}
