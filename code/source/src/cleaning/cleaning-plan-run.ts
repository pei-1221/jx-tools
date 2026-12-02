import { applyQuery, queryHistory, queryLabels, validateQueryPlan, type Grid, type Query } from './table-query'
import type {Decision,Issue,Review} from './query-review'
import type {DataVersion} from '../domain/project'
import {request} from '../account/client'
import {sameSpace,currentSpace,loadProject,type ProjectSpace} from '../domain/local-project'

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

type Task={module:'cleaning';owner:string;task:string}
type Receipt={settled:boolean;source:string}
const prefix='jx.cleaning.apply.v1:'
const key=(task:Task)=>prefix+task.owner+':'+task.task
const body=(owner:string,task:string):Task=>({module:'cleaning',owner,task})
const hex=(buf:ArrayBuffer)=>Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('')

/** 使用旧清洗批次指纹，使同一批数据重试或改选截止步时继续使用原回执。 */
async function identify(owner:string,batch:string,related:string,bytes:Uint8Array){
  const file=await crypto.subtle.digest('SHA-256',Uint8Array.from(bytes))
  const encoded=new TextEncoder().encode(JSON.stringify([owner,'cleaning',batch,related,...new Uint8Array(file)]))
  return body(owner,hex(await crypto.subtle.digest('SHA-256',encoded)))
}
async function settle(task:Task){
  await request<Receipt>('member-claim',task)
  localStorage.removeItem(key(task))
}
/** 先预占，再提交工作台版本。只有本地提交成功才结算。工作区重载后可续办遗留回执。 */
export async function applyPaid(space:ProjectSpace,batch:string,related:string,bytes:Uint8Array|undefined,active:()=>boolean,save:(receipt:string)=>Promise<void>){
  if(!space.owner||!bytes?.byteLength)throw Error('请登录并重新打开当前文件。')
  const task=await identify(space.owner,batch,related,bytes)
  if(!active()||!sameSpace(space,await currentSpace()))throw Error('当前账号或文件已经变化。')
  const hold=await request<Receipt>('member-start',task)
  let saved=false
  try{
    if(!active()||!sameSpace(space,await currentSpace()))throw Error('请在当前账号中重新预览。')
    if(!hold.settled)localStorage.setItem(key(task),'prepared')
    await save(task.task)
    saved=true
    if(!hold.settled){
      localStorage.setItem(key(task),'saved')
      try{await settle(task)}catch{throw Error('结果已保存，权益待核对。请重试结算。')}
    }
  }catch(e){
    if(!saved&&!hold.settled){
      if(localStorage.getItem(key(task))==='prepared')localStorage.removeItem(key(task))
      await request('member-cancel',task).catch(()=>undefined)
    }
    throw e
  }
}
/** 仅续办本浏览器、当前账号亲自发起且已经提交的操作。 */
export async function resumePayment(space:ProjectSpace,history:RecordedStep[]){
  if(!space.owner)return
  const owner=space.owner, marker=prefix+owner+':'
  const receipts=new Set(history.map(q=>q.cleaningApplyReceipt).filter(Boolean))
  for(const id of Object.keys(localStorage).filter(k=>k.startsWith(marker))){
    const hash=id.slice(marker.length), task=body(owner,hash)
    if(!/^[a-f0-9]{64}$/.test(hash)||(!receipts.has(hash)&&localStorage.getItem(id)!=='saved'))continue
    if(localStorage.getItem(id)!=='saved'){
      const stored=await loadProject(undefined,space)
      if(!stored||!('versions' in stored)||!stored.versions.some(v=>queryHistory(v)?.some(q=>(q as RecordedStep).cleaningApplyReceipt===hash)))continue
    }
    if(!sameSpace(space,await currentSpace()))return
    await request('member-start',task)
    await settle(task)
  }
}
