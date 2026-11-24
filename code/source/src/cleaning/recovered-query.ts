import type { CleaningState, DataVersion, CellEdit } from '../domain/project.ts'
import type { CleaningStep } from './types.ts'
import type { Query } from './table-query.ts'

/** 保留旧规则的次序、列索引、参数和原值核对信息，整套重放时使用原算法。 */
function batch(rules:CleaningStep[]):Query {
  return {action:'saved',columns:[],mode:'',value:'',extra:'',sheet:'',target:'项目步骤',rules}
}

/** 将旧项目的单元格编辑转为可重放的修改记录。 */
function editsRule(input:DataVersion,edits:CellEdit[],reason:string):CleaningStep {
  const records=new Map(edits.map(/* 按行列定位历史单元格修改。 */ edit=>[edit.row+':'+edit.column,edit]))
  return {id:'recovered-edits',operation:'manualCorrection',columns:[...new Set(edits.map(/* 收集历史修改涉及的列。 */ e=>e.column))],
    corrections:[...records.values()].map(/* 将历史修改转换为带原值的核对记录。 */ e=>({inputRow:e.row,column:e.column,value:e.value,
      original:input.rows[e.row]?.[e.column]??null,reason:reason.trim()||'从项目恢复'}))}
}

/** 从已保存的结果或待执行草稿读取工作台历史。仅打开项目时不会写入新版本。 */
export function recoveredQuery(input:DataVersion,state:CleaningState,result?:DataVersion):Query[]|undefined {
  if(result){
    const config=result.operation?.config as {pipeline?:CleaningStep[];edits?:CellEdit[];trimColumn?:number;deduplicate?:boolean}|undefined
    if(Array.isArray(config?.pipeline))return [batch(config.pipeline)]
    if(config?.edits?.length && config.trimColumn===-1 && !config.deduplicate)
      return [batch([editsRule(input,config.edits,result.operation!.reason)])]
    return undefined
  }
  if(state.redoId)return undefined
  const plan:Query[]=[]
  if(state.pipeline?.length)plan.push(batch(state.pipeline))
  if(state.draft?.edits.length)plan.push(batch([editsRule(input,state.draft.edits,state.draft.reason)]))
  return plan.length?plan:undefined
}
