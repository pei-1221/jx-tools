import { applyQuery, queryLabels, validateQueryPlan, type Grid, type Query } from './table-query'
import type {Decision,Issue,Review} from './query-review'
import type {DataVersion} from '../domain/project'

export type RecordedStep = Query & {cleaningApplyReceipt?:string;cleaningApplyWrite?:string}
export function portableSteps(steps:RecordedStep[]) {
  return steps.map(({cleaningApplyReceipt: _receipt,cleaningApplyWrite: _write,...step})=>step)
}
export function stepDetail(q:Query) {
  const col=q.columns.join('、')
  switch(q.action){
    case 'replace':return col+'　'+q.value+' → '+(q.extra||'（空）')
    case 'rename':return col+' → '+q.target
    case 'sort':return col+'　'+(q.mode==='desc'?'降序':'升序')
    case 'tables':return [q.sheet,col,q.target].filter(Boolean).join(' · ')
    case 'removeTailRows':return q.value+' 行'
    case 'combine':case 'formula':case 'group':return [col,q.target].filter(Boolean).join(' → ')
    case 'fillValue':case 'round':case 'dateOffset':return [col,q.value].filter(Boolean).join(' · ')
    default:return col
  }
}
export function stepName(q:Query){
  return q.action==='type'?({number:'文本转数字',date:'统一日期格式',text:'转为文本'}[q.mode as 'number'|'date'|'text']||queryLabels.type):queryLabels[q.action]
}

export type ReuseIssue=Issue & {key:string;step:number;field:string;groupKey?:string;sourceColumn:number}
export type Choices=ReadonlyMap<string,Decision>

/** 逐步绑定新表的字段，仅保留选中步的前、后网格。 */
export function previewPrefix(base:Grid,steps:Query[],count:number,input:DataVersion,sheets:DataVersion[],existing:number,choices:Choices=new Map()){
  let before=base,after=base
  const mapped:Query[]=[]
  const issues:ReuseIssue[]=[]
  for(let i=0;i<count;i++){
    try{
      const q=steps[i]
      validateQueryPlan([q])
      if(existing+i+1>40)throw Error('当前表合并后的操作步骤超过 40 步。')
      let step=q
      if(q.action==='tables'){
        const matches=sheets.filter(s=>s.sheetName===q.sheet&&s.id!==input.id)
        if(matches.length!==1)throw Error('需要唯一的关联工作表「'+q.sheet+'」。')
        step={...q,sheet:matches[0].id}
      }
      before=after
      const review:Review={issues:[],duplicates:[]}
      after=applyQuery(before,{...step,review:true},sheets,input.date1904,review,true)
      if(review.issues.length){
        const decisions:Decision[]=[]
        for(const issue of review.issues){
          const groupKey=before.groupKeys?.[issue.row-1]??undefined
          const key=JSON.stringify([i,groupKey??issue.id,issue.column,issue.original])
          const entry={...issue,step:i+1,field:before.headers[issue.column],groupKey,key,sourceColumn:before.sourceColumns?.[issue.column]??issue.column}
          issues.push(entry)
          const choice=choices.get(key)
          if(choice)decisions.push({...choice,id:issue.id,groupKey})
        }
        step={...step,review:true,decisions}
        if(decisions.some(decision=>decision.value!==undefined))
          after=applyQuery(before,step,sheets,input.date1904,undefined,true)
      }
      mapped.push(step)
    }catch(e){return {before,after,mapped,issues,failed:i+1,error:'第 '+(i+1)+' 步：'+(e instanceof Error?e.message:'无法执行')}}
  }
  return {before,after,mapped,issues,failed:0,error:''}
}
