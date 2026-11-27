import { useId, useRef, useState } from 'react'
import { RosterDialog } from './RosterDialog'
import { RuleScopePicker } from './RuleScopePicker'
import { resolveSchedule, type Roster, type Scope } from '../domain/attendance-workbench/roster'
import { planTransfer, scheduledParts, spanLabel, transferPartsOnDate, type ShiftTransfer, type TransferForm } from '../domain/attendance-workbench/shift-transfer'
import type { AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'
import { length } from '../domain/attendance-workbench/time'
import './shift-transfer.css'

type Props={workspace:AttendanceWorkspace;plan:Roster;days:string[];employees:Employee[];initialDate?:string;scopes?:Scope[];original?:ShiftTransfer;save:(next:Roster)=>Promise<void>;close:()=>void;back?:()=>void}
const clockText=(text:string)=>/^\d{3,4}$/.test(text)?text.padStart(4,'0').replace(/^(\d\d)(\d\d)$/,'$1:$2'):text
function pretty(seconds:number){const h=Math.floor(seconds/3600),m=Math.round(seconds%3600/60);return [h?h+' 小时':'',m?m+' 分钟':''].filter(Boolean).join(' ')||'0 小时'}
/** 只维护一份双日草稿，预览和保存由同一个排班解析器生成。 */
export function ShiftTransferDialog({workspace,plan,days,employees,initialDate,scopes=[],original,save,close,back}:Props){
  const [scope,setScope]=useState<Scope[]>(()=>original?original.members.map(m=>({by:'employee',value:m.id})):scopes)
  const [open,setOpen]=useState(false),panelId=useId(), [error,setError]=useState(''),[busy,setBusy]=useState(false),locked=useRef(false)
  const from=initialDate&&days.includes(initialDate)?initialDate:days[0]
  const [form,setForm]=useState<TransferForm>(()=>original?{from:original.from,to:original.to,whole:original.whole,start:original.start,end:original.end,newStart:original.newStart,newEnd:original.newEnd}:{from,to:'',whole:false,start:'',end:'',newStart:'',newEnd:''})
  const without={...plan,transfers:(plan.transfers||[]).filter(t=>t.id!==original?.id)}
  const project={...workspace,roster:{name:workspace.roster?.name||'',plan:without}}
  const members=employees.filter(e=>scope.some(s=>s.by==='all'||s.value===(s.by==='employee'?e.id:e.department)))
  const resolve=(e:Employee,d:string)=>resolveSchedule(project,e,d)
  let draft:ShiftTransfer|undefined,problem=''
  const ready=members.length&&form.from&&form.to&&(form.whole||(form.start&&form.end&&form.newStart&&form.newEnd))
  if(ready)try{
    if(!days.includes(form.from)||!days.includes(form.to))throw Error('请选择当前考勤月份内的日期。')
    draft=planTransfer(form,members,resolve,original?.id||'preview')
    if(original&&members.length!==original.members.length&&scope.some(s=>s.by==='employee'&&!employees.some(e=>e.id===s.value)))throw Error('部分原员工未包含在当前文件，请重新选择适用员工。')
  }catch(e){problem=e instanceof Error?e.message:'排班无效。'}
  const picker={scopes:scope,employees,change:setScope,panelId,open,toggle:setOpen}
  function patch(k:keyof TransferForm,value:string|boolean){
    setError('')
    setForm(previous=>{
      const next={...previous,[k]:value}
      if(k==='start'&&(!previous.newStart||previous.newStart===previous.start))next.newStart=String(value)
      if(k==='end'&&(!previous.newEnd||previous.newEnd===previous.end))next.newEnd=String(value)
      return next
    })
  }
  async function commit(){
    if(!draft||locked.current)return
    locked.current=true;setBusy(true);setError('')
    try{
      const change={...draft,id:original?.id||Array.from(crypto.getRandomValues(new Uint32Array(4)), word => word.toString(16).padStart(8,'0')).join('')}
      const transfers=original?(plan.transfers||[]).map(t=>t.id===original.id?change:t):[...without.transfers,change]
      const next={...plan,transfers}
      for(const m of employees)for(const date of new Set([form.from,form.to,...(original?[original.from,original.to]:[])])){
        const result=resolveSchedule({...project,roster:{name:project.roster.name,plan:next}},m,date)
        if(result.issue&&transfers.some(t=>(t.to===date||t.from===date)&&t.members.some(p=>p.id===m.id)))throw Error(m.name+' · '+date+' · '+result.issue)
      }
      await save(next)
    }catch(e){setError(e instanceof Error?e.message:'保存失败，请重试。')}
    finally{locked.current=false;setBusy(false)}
  }
  const timeInput=(k:'start'|'end'|'newStart'|'newEnd',label:string)=> <label className="st-time"><span className="st-mobile">{label.slice(-4)}</span><input aria-label={label} inputMode="numeric" maxLength={5} placeholder="HH:mm" value={form[k]} onChange={e=>patch(k,e.target.value)} onBlur={e=>patch(k,clockText(e.target.value))}/><i aria-hidden="true"/></label>
  const displayDay=(date:string)=>date?date.slice(5)+'（周'+'日一二三四五六'[new Date(date+'T12:00Z').getUTCDay()]+'）':''
  const info=new Map<string,{names:string[];rows:string[][];delta:number;out:number;add:number}>()
  if(draft)for(const m of draft.members){
    const person=members.find(p=>p.id===m.id)!
    const rows=[form.from,form.to].map(date=>{const before=scheduledParts(resolve(person,date)),after=transferPartsOnDate(before,[draft!],person.id,date);return [displayDay(date),before.map(spanLabel).join('、')||'全天排休',after.map(spanLabel).join('、')||'全天排休']})
    const out=length(m.out.map(p=>p.span)),add=length(m.add.map(p=>p.span)),key=JSON.stringify([rows,out,add])
    const group=info.get(key)||{names:[],rows,out,add,delta:add-out};group.names.push(person.name);info.set(key,group)
  }
  return <RosterDialog title={original?'编辑临时调班':'增加考勤规则'} className="st-dialog" busy={busy} close={close}>
    <form onSubmit={e=>{e.preventDefault();void commit()}}>
      <div className="st-body"><p className="editor-name">规则名称 <strong>{workspace.roster?.name||'当前考勤规则'}</strong></p>
      <div className="st-pair"><RuleScopePicker {...picker}/><label>当天安排<select value="transfer" disabled={!back} onChange={()=>back?.()}><option value="transfer">临时调班</option>{back&&<option value="work">调整班次</option>}</select></label></div>
      {open&&<RuleScopePicker {...picker} panel/>}
      <div className="st-mode" role="group" aria-label="调班范围"><span>调班范围</span>{[false,true].map(v=><button key={String(v)} type="button" aria-pressed={form.whole===v} onClick={()=>patch('whole',v)}>{v?'整班':'指定时间'}</button>)}</div>
      <div className="st-entry"><div className="st-labels"><span/><span>日期</span><span>{form.whole?'班次时间':'上班时间'}</span><span>{!form.whole&&'下班时间'}</span></div>
      {(['from','to'] as const).map((key,i)=>{const label=i?'调整后':'原排班';let whole='按员工原班次';if(form.whole&&members.length===1&&days.includes(form.from)){const day=resolve(members[0],form.from);whole=day.issue||scheduledParts(day).map(spanLabel).join('、')||'全天排休'}return <div key={key} className="st-row"><strong>{label}</strong><label><span className="st-mobile">日期</span><input type="date" min={days[0]} max={days.at(-1)} aria-label={label+'日期'} value={form[key]} onChange={e=>patch(key,e.target.value)}/></label>{form.whole?<span className="st-whole">{whole}</span>:<>{timeInput(i?'newStart':'start',label+'上班时间')}{timeInput(i?'newEnd':'end',label+'下班时间')}</>}</div>})}</div>
      <div aria-live="polite">{[...info].map(([key,g])=><div className="st-preview" key={key}><b>{members.length>1?g.names.join('、'):'调班预览'}</b><table><thead><tr>{['日期','调整前','调整后'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{g.rows.map(row=><tr key={row[0]}>{row.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></table><p>调出 {pretty(g.out)}，调入 {pretty(g.add)}。<strong>{g.delta?'计划工时'+(g.delta>0?'增加 ':'减少 ')+pretty(Math.abs(g.delta)):'计划工时不变'}</strong></p></div>)}</div>
      {(error||problem)&&<p className="st-error" role="alert">{error||problem}</p>}</div>
      <footer><button type="button" className="secondary" disabled={busy} onClick={close}>取消</button><button type="submit" className="primary" disabled={!draft||busy}>{original?'保存调班':'确认调班'}</button></footer>
    </form>
  </RosterDialog>
}
/** 一条记录对应两个日期，供规则列表整体编辑和撤销。 */
export function TransferRows({list,employees,edit,remove}:{list:ShiftTransfer[];employees:Employee[];edit:(r:ShiftTransfer)=>void;remove:(r:ShiftTransfer)=>void}){
  return list.length?<ul className="st-rule-list">{list.map(r=><li key={r.id}><span><b>{r.members.map(m=>employees.find(e=>e.id===m.id)?.name||m.id).join('、')}</b><small>临时调班</small></span><span>{r.from} {r.whole?'整班':r.start+'–'+r.end}<br/>调至 {r.to} {r.whole?'整班':r.newStart+'–'+r.newEnd}</span><span><button className="text" onClick={()=>edit(r)}>编辑</button><button className="text" onClick={()=>remove(r)}>撤销</button></span></li>)}</ul>:null
}
