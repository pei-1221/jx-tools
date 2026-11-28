import { resolveSchedule, type Adjustment, type Roster, type Scope } from '../domain/attendance-workbench/roster.ts'
import { getTransferBands, previewTransferGroups, type ShiftTransfer, type TransferBand } from '../domain/attendance-workbench/shift-transfer.ts'
import type { AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'

export type Single = { kind:'date'; rules:Adjustment[] } | {
  kind:'transfer'; from:string; to:string; ids:string[]; whole:boolean; bands:TransferBand[]
}
export type SavedPlan = Roster & { singles?:Single[] }
export type Draft = { item:Single; dates:string[]; selected:boolean }
export type DraftEditor = {
  plan:Roster; scopes:Scope[]; indices:number[]; original?:ShiftTransfer
  slot:Adjustment; dates:string[]; copy:boolean; close:()=>void; save:(result:Roster)=>void
}

/** 可复用的调班只带人员和时段，下次应用时重新计算应出勤。 */
export function transferItem(move:ShiftTransfer):Single {
  return {kind:'transfer',from:move.from,to:move.to,ids:move.members.map(m=>m.id),whole:move.whole,bands:getTransferBands(move)}
}
export const sourceDates=(item:Single)=>item.kind==='date'?[item.rules[0].when]:[item.from,item.to]
export const makeDraft=(item:Single,month:string):Draft=>({item,selected:true,dates:sourceDates(item).map(d=>d.startsWith(month+'-')?d:'')})
export function singleLabel(item:Single,employees:Employee[]){
  const lookup=(id:string)=>{const e=employees.find(emp=>emp.id===id);return e?(employees.some(other=>other.id!==id&&other.name===e.name)?e.name+'（'+id+'）':e.name):'工号 '+id}
  if(item.kind==='transfer')return {kind:'临时调班',scope:item.ids.map(lookup).join('、'),work:item.whole?'整班调动':item.bands.map(b=>b.start+'–'+b.end+' → '+b.newStart+'–'+b.newEnd).join('、')}
  const r=item.rules[0] as Adjustment & {segments?:{kind:string;start:string;end:string}[]}
  return {kind:'指定日期排班',scope:item.rules.map(s=>s.by==='all'?'全体员工':s.by==='department'?'部门 '+s.value:lookup(s.value)).join('、'),
    work:r.rest?'全天排休':r.segments?.map(s=>(s.kind==='work'?'上班 ':'排休 ')+s.start+'–'+s.end).join('、')??((r.start||'沿用')+'–'+(r.end||'沿用'))}
}

/** 为原规则编辑器准备独立的排班副本；即使取消，也不会写入本月项目。 */
export function prepareEditor(base:Roster,row:Draft,copy:boolean,month:string,close:()=>void,commit:(rows:Draft[])=>void):DraftEditor{
  const {item}=row, dates=copy?row.dates.map(()=>''):[...row.dates]
  const scopes:Scope[]=item.kind==='date'?item.rules.map(({by,value})=>({by,value})):item.ids.map(value=>({by:'employee',value}))
  const slot:Adjustment={...(item.kind==='date'?item.rules[0]:{}),...scopes[0],period:'date',when:sourceDates(item)[0]}
  const weekly=base.adjustments.filter(a=>a.period==='week')
  const seeds=item.kind==='date'?item.rules:[]
  const context=item.kind==='transfer'?(base.transfers??[]):[]
  const plan:Roster={groups:base.groups,adjustments:item.kind==='transfer'?[...base.adjustments]:[...weekly,...seeds],transfers:[...context]}
  const original:ShiftTransfer|undefined=item.kind==='transfer'?{id:'template-editor',from:dates[0],to:dates[1],whole:item.whole,bands:item.bands,
    start:'',end:'',newStart:'',newEnd:'',members:item.ids.map(id=>({id,out:[],add:[]}))}:undefined
  if(original&&!copy)plan.transfers!.push(original)
  return {plan,scopes,slot,dates,original,copy,indices:seeds.map((_,i)=>weekly.length+i),close,
    save(next){
      const replacements:Draft[]=[]
      if(item.kind==='date'){
        const edits=next.adjustments.filter(a=>a.period==='date'&&!seeds.includes(a)&&a.when.startsWith(month+'-'))
        for(const date of new Set(edits.map(a=>a.when))){
          const rules=edits.filter(a=>a.when===date).map(a=>({...a,when:item.rules[0].when}))
          replacements.push({item:{kind:'date',rules},dates:[date],selected:copy||row.selected})
        }
      }else for(const move of next.transfers??[]){
        if(context.some(existing=>existing.id===move.id))continue
        const value=transferItem(move)
        if(value.kind==='transfer')replacements.push({item:{...value,from:item.from,to:item.to},dates:[move.from,move.to],selected:copy||row.selected})
      }
      if(!replacements.length)throw Error('请选择要应用到本月的安排。')
      commit(replacements)
    }}
}

/** 先放入指定日期的安排，再依据新月份实际排班生成调班。整批检查通过才交给项目保存。 */
export function materializeSingles(base:Roster,rows:Draft[],month:string,workspace:AttendanceWorkspace,employees:Employee[]):Roster{
  const selected=rows.filter(r=>r.selected)
  const plan:Roster={...base,adjustments:[...base.adjustments],transfers:[...(base.transfers??[])]}
  const sameRule=(a:Adjustment,b:Adjustment)=>JSON.stringify(Object.entries(a).sort())===JSON.stringify(Object.entries(b).sort())
  for(const {item,dates} of selected){
    for(const date of dates){
      const t=new Date(date+'T00:00:00Z')
      if(!date.startsWith(month+'-')||!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==date)throw Error('请选择本月的有效日期。')
    }
    if(item.kind!=='date')continue
    for(const r of item.rules){
      if(r.by!=='all'&&!employees.some(e=>(r.by==='employee'?e.id:e.department)===r.value))throw Error('本月找不到适用范围「'+r.value+'」，请编辑或取消勾选。')
      const next={...r,when:dates[0]}
      const existing=plan.adjustments.find(a=>a.period==='date'&&a.when===next.when&&a.by===next.by&&a.value===next.value)
      if(existing&&!sameRule(existing,next))throw Error(next.when+' 已有同范围的指定日期排班，请调整日期或安排。')
      if(!existing)plan.adjustments.push(next)
    }
  }
  const regular=plan.groups.find(g=>g.by==='all')?.rules??workspace.rules
  const project={...workspace,rules:{...regular,workDates:workspace.rules.workDates,restDates:workspace.rules.restDates},roster:{name:'本月安排',plan}}
  for(const {item,dates} of selected){
    if(item.kind!=='transfer')continue
    const people=employees.filter(e=>item.ids.includes(e.id))
    if(!people.length||people.length!==item.ids.length)throw Error('本月人员与调班名单不一致，请编辑人员或取消勾选。')
    const [from,to]=dates,form={from,to,whole:item.whole,bands:item.bands}
    const existing=plan.transfers!
    if(existing.some(m=>m.from===from&&m.to===to&&m.whole===form.whole&&m.members.length===people.length&&m.members.every(s=>item.ids.includes(s.id))&&JSON.stringify(getTransferBands(m))===JSON.stringify(form.bands)))continue
    const [preview]=previewTransferGroups([form],people,(emp,date)=>resolveSchedule(project,emp,date),month,existing).groups
    if(!preview?.transfer)throw Error(preview?.error||'请核对调班人员、日期和时段。')
    existing.push({...preview.transfer,id:Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('')})
  }
  return plan
}
