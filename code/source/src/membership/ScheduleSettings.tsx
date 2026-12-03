import * as React from 'react'
import type { AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'
import type { Roster, ShiftGroup, Scope } from '../domain/attendance-workbench/roster'
import type { ShiftTransfer } from '../domain/attendance-workbench/shift-transfer'

import { makeDraft, materializeSingles, prepareEditor, singleLabel, sourceDates, transferItem, type Draft, type DraftEditor, type SavedPlan, type Single } from './single-arrangements'
type Saved = SavedPlan | ShiftGroup[]
type Row = { key:string; kind:string; monthly:boolean; scope:string; when:string; summary:string; detail?:string; actions?:Actions; single?:Single }
type Actions = { copy:()=>void; edit:()=>void; remove:()=>void }
type Entry = { slot:Scope & {period:'regular'|'week'|'date';when:string}; indices:number[]; scopes:Scope[] }
type CardProps = {
  workspace:AttendanceWorkspace; employees:Employee[]; renderEditor:(s:DraftEditor,name:string)=>React.ReactNode
  confirmRemove:()=>Promise<boolean>
  rows:Row[]; saved:Record<string,Saved>; active:string; plan:Roster; month:string
  disabled:boolean; login?:()=>void; loginForPlans?:()=>Promise<unknown>; add:()=>void
  template:(v:Saved)=>Roster; describe:(v:Roster)=>Row[]
  apply:(name:string,plan:Roster)=>Promise<void>
  store:(name:string,value:SavedPlan|null,previous:Saved|undefined)=>Promise<void>
  confirmDelete:(name:string)=>Promise<boolean>
}

/** 常规班的摘要直接读取实际班次及午休配置。 */
function shiftText(r:AttendanceWorkspace['rules']) {
  const times=r.points.map(p=>p.scheduled.slice(0,5))
  const four=r.mode==='four'
  const clocks=four?[[times[0],times[1]],[times[2],times[3]]]:[[times[0],times[3]]]
  const minutes=(t:string)=>Number(t.slice(0,2))*60+Number(t.slice(3,5))
  const lunch=!four && r.lunch?.enabled ? r.lunch : undefined
  const duration=clocks.reduce((sum,[a,b])=>sum+minutes(b)-minutes(a),0)-(lunch?minutes(lunch.end)-minutes(lunch.start):0)
  return {summary:clocks.map(pair=>pair.join('–')).join('、'),detail:(four?'四次打卡':'两次打卡')+(lunch?' · 午休 '+lunch.start+'–'+lunch.end:'')+' · '+Number((duration/60).toFixed(2))+' 小时'}
}

/** 主表和方案详情共用相同的日期、班次、人员显示。回调保留源规则索引。 */
export function scheduleRows<T extends Entry>(plan:Roster, employees:Employee[], entries:T[],
  describe:(row:T)=>{summary:string;detail?:string;issue?:string},
  ruleActions?:(row:T)=>Actions, transferActions?:(row:ShiftTransfer)=>Actions):Row[] {
  const names=new Map(employees.map(e=>[e.id,e.name]))
  const counts=new Map<string,number>()
  employees.forEach(e=>counts.set(e.name,(counts.get(e.name)??0)+1))
  const person=(id:string)=>{const n=names.get(id);return n?(counts.get(n)===1?n:n+'（'+id+'）'):'工号 '+id}
  const scope=(s:Scope)=>s.by==='all'?'全体员工':s.by==='department'?'部门 '+s.value:person(s.value)
  const date=(v:string)=>Number(v.slice(5,7))+' 月 '+Number(v.slice(8,10))+' 日'
  const rows:Row[]=entries.map(r=>{
    const {period,when}=r.slot
    const description:{summary:string;detail?:string;issue?:string}=period==='regular'?shiftText(plan.groups[r.indices[0]].rules):describe(r)
    return {key:period+r.indices.join(','),kind:period==='regular'?'常规班次':period==='week'?'每周重复':'指定日期排班',
      single:period==='date'?{kind:'date',rules:r.indices.map(i=>plan.adjustments[i])}:undefined,
      scope:r.scopes.map(scope).join('、'),monthly:period==='date',
      when:period==='regular'?'常规工作日':period==='week'?'每周'+'日一二三四五六'[Number(when)]:date(when),
      summary:description.summary,detail:description.issue||description.detail,actions:ruleActions?.(r)}
  })
  for(const move of plan.transfers??[]){
    const bands=move.bands??[move]
    rows.push({key:'transfer-'+move.id,kind:'临时调班',scope:move.members.map(m=>person(m.id)).join('、'),
      monthly:true,single:transferItem(move),when:date(move.from)+' → '+date(move.to),summary:move.whole?'整班调动':bands.map(b=>b.start+'–'+b.end+' → '+b.newStart+'–'+b.newEnd).join('、'),actions:transferActions?.(move)})
  }
  return rows
}

/** 用方案的长期规则替换本月长期部分，保留本月已有的单次安排。 */
export function applyScheduleTemplate(base:Roster,current:Roster,month:string):Roster {
  return {...base,adjustments:[...base.adjustments.filter(r=>r.period==='week'),...current.adjustments.filter(r=>r.period==='date'&&r.when.startsWith(month+'-'))],
    transfers:current.transfers?.filter(r=>r.from.startsWith(month+'-')&&r.to.startsWith(month+'-'))}
}

/** 分组清单沿用原有的行级操作和规则编辑器。 */
export function ScheduleSettings(props:CardProps){
  const [open,setOpen]=React.useState(false)
  return <section className="card jx-schedule-settings">
    <div className="jx-sc-head"><h2>考勤排班设置</h2><div>{props.login?<><button type="button" disabled={props.disabled} onClick={()=>setOpen(true)}>保存本月规则</button>
      <button type="button" disabled={props.disabled} onClick={()=>{if(props.loginForPlans)void props.loginForPlans().then(ok=>{if(ok)setOpen(true)});else props.login?.()}}>登录使用</button></>:<>
      <button className="secondary" type="button" disabled={props.disabled} onClick={()=>setOpen(true)}>排班方案</button>
      <button type="button" className="primary" disabled={props.disabled} onClick={props.add}>新增规则</button></>}</div></div>
    {!props.login && [false,true].map(monthly=>{
      const rows=props.rows.filter(r=>r.monthly===monthly)
      return <details key={String(monthly)} open className="jx-sc-group"><summary>{monthly?'仅本月生效的安排':'可存入方案的规则'} <small>{rows.length} 项</small></summary>
        {rows.length?<table><thead><tr>{['规则类型','适用范围','生效日期','班次安排','操作'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
          {rows.map(r=><tr key={r.key}><td>{r.kind}</td><td>{r.scope}</td><td>{r.when}</td><td>{r.summary}{r.detail&&<small>{r.detail}</small>}</td>
          <td><div className="jx-sc-ops">{r.actions&&(['copy','edit','remove'] as const).map((k,i)=><button type="button" key={k} disabled={props.disabled} onClick={r.actions?.[k]}>{['复制','编辑','删除'][i]}</button>)}</div></td></tr>)}
        </tbody></table>:<p className="jx-sc-empty">{monthly?'本月暂无单次安排':'暂无常规或每周规则'}</p>}</details>})}
    {open&&<PlanDialog {...props} close={()=>setOpen(false)}/>}
  </section>
}

/** 浏览方案只改变选中状态，点击应用或保存才写入当前项目或账号。 */
function PlanDialog(p:CardProps & {close:()=>void}){
  const dialog=React.useRef<HTMLDialogElement>(null), lock=React.useRef(false)
  const [selected,select]=React.useState(p.active),[saving,setSaving]=React.useState(!!p.login),[update,setUpdate]=React.useState(false)
  const [draft,setDraft]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('')
  const [included,setIncluded]=React.useState<string[]|null>(null)
  const [applying,setApplying]=React.useState<Draft[]|null>(null)
  const [editor,setEditor]=React.useState<DraftEditor>()
  const monthly=p.rows.filter(r=>r.single)
  const changeRow=(i:number,row:Draft)=>setApplying(old=>old?.map((r,k)=>k===i?row:r)??null)
  const savedItem=(key:string)=>p.saved[key]
  function openDraft(i:number,copy:boolean){
    if(!applying||!key)return
    setError('')
    let base=applyScheduleTemplate(p.template(savedItem(key)),p.plan,p.month)
    if(applying[i].item.kind==='transfer'){
      const dates=applying.filter(row=>row.selected&&row.item.kind==='date'&&validDates(row))
      try{base=materializeSingles(base,dates,p.month,p.workspace,p.employees)}
      catch(err){setError(err instanceof Error?err.message:'请检查指定日期排班。');return}
    }
    const session=prepareEditor(base,applying[i],copy,p.month,()=>setEditor(undefined),rows=>{
      setApplying(old=>old?[...old.slice(0,i+(copy?1:0)),...rows,...old.slice(i+1)]:null)
      setEditor(undefined)
    })
    setEditor(session)
  }
  function validDates(row:Draft){
    return row.dates.every(d=>d.startsWith(p.month+'-')&&/^\d{4}-\d{2}-\d{2}$/.test(d))&&(row.dates.length===1||row.dates[0]!==row.dates[1])
  }
  const keys=Object.keys(p.saved),key=keys.includes(selected)?selected:keys[0],active=Object.hasOwn(p.saved,p.active)
  React.useEffect(()=>{const el=dialog.current;el?.showModal();return ()=>el?.close()},[])
  async function run(fn:()=>Promise<void>){if(lock.current||p.disabled)return;lock.current=true;setBusy(true);setError('')
    try{await fn()}catch(err){setError(err instanceof Error?err.message:'操作失败，请重试。')}finally{lock.current=false;setBusy(false)}}
  let preview:Row[]=[],problem=''
  const selectedPlan=p.saved[key]
  const singleItems=Array.isArray(selectedPlan)?[]:selectedPlan?.singles??[]
  if(!saving&&key)try{preview=p.describe(p.template(p.saved[key]))}catch(e){problem=e instanceof Error?e.message:'方案格式无效。'}
  return <dialog className="jx-sc-dialog" ref={dialog} aria-label="排班方案" onCancel={e=>{e.preventDefault();if(e.target===e.currentTarget&&!lock.current&&!editor)p.close()}}>
    <div className="jx-sc-head"><h2>{saving?'保存本月规则':applying?'应用排班方案':'排班方案'}</h2><button type="button" className="secondary" disabled={busy} aria-label="关闭" onClick={p.close}>×</button></div>
    <fieldset disabled={busy||p.disabled}>
    {saving?<div className="jx-sc-save"><div><label><input type="radio" checked={!update} onChange={()=>setUpdate(false)}/>另存为新方案</label>
    {active&&<label><input type="radio" checked={update} onChange={()=>setUpdate(true)}/>更新正在使用的方案</label>}</div>
    <label>方案名称<input type="text" maxLength={60} value={update?p.active:draft} disabled={update} onChange={e=>setDraft(e.target.value)}/></label>
    {monthly.length>0?<><label className="jx-once-option"><input type="checkbox" checked={included!==null} onChange={e=>setIncluded(e.target.checked?monthly.map(r=>r.key):null)}/>同时保存本月单次安排</label>
    {included!==null&&<div className="jx-once-list">{monthly.map(r=><label className="jx-once-item" key={r.key}><input type="checkbox" checked={included.includes(r.key)} onChange={e=>setIncluded(e.target.checked?[...included,r.key]:included.filter(k=>k!==r.key))}/>
      <span><strong>{r.kind} · {r.when}</strong><small>{r.scope} · {r.summary}</small></span></label>)}</div>}</>:<small>只保存常规班次和每周重复规则。</small>}</div>
    :applying?<><div className="jx-once-base"><strong>{key}</strong>{preview.map(r=><small key={r.key}>{r.kind} · {r.scope} · {r.summary}</small>)}</div>
    {applying.length>0&&<p>选择要应用的单次安排，填写本月日期。</p>}
    <div className="jx-once-list">{applying.map((row,i)=>{
      const label=singleLabel(row.item,p.employees)
      return <div key={i} className="jx-once-item"><div className="jx-once-head"><label><input type="checkbox" checked={row.selected} onChange={e=>changeRow(i,{...row,selected:e.target.checked})}/><strong>{label.kind} · {label.scope}</strong></label>
        <div className="jx-sc-ops">{['复制','编辑','删除'].map((action,k)=><button type="button" className="jx-sc-link" key={action} onClick={()=>{if(k<2)openDraft(i,k===0);else void run(async()=>{if(await p.confirmRemove())setApplying(old=>old?.filter((_,idx)=>idx!==i)??null)})}}>{action}</button>)}</div></div>
        <small>原安排 {sourceDates(row.item).join(' → ')} · {label.work}</small>
        {row.selected&&<div className="jx-once-dates">{row.dates.map((d,j)=><label key={j}>{row.dates.length===1?'生效日期':j?'调入日期':'调出日期'}<input type="date" value={d} min={p.month+'-01'} max={p.month+'-'+new Date(Number(p.month.slice(0,4)),Number(p.month.slice(5)),0).getDate()} onChange={e=>changeRow(i,{...row,dates:row.dates.map((v,index)=>index===j?e.target.value:v)})}/></label>)}</div>}
        {row.selected&&row.dates.length===2&&row.dates[0]&&row.dates[0]===row.dates[1]&&<small role="alert">调出日期和调入日期须不同。</small>}
      </div>
    })}</div></>:key?<div className="jx-sc-plans"><aside><h3>已保存方案</h3>{keys.map(n=><button key={n} type="button" aria-pressed={key===n} onClick={()=>{select(n);setError('')}}>{n}{p.active===n&&<small>本月使用中</small>}</button>)}</aside>
    <div className="jx-sc-detail"><h3>{key}</h3>{problem?<p role="alert">{problem}</p>:preview.map(r=><div key={r.key}><strong>{r.kind} · {r.scope}</strong><small>{r.when}</small>{r.summary}<small>{r.detail}</small></div>)}
    {!!singleItems.length&&<small>含 {singleItems.length} 项单次安排</small>}<small>应用时保留本月的指定日期排班和临时调班。</small></div></div>:<p className="jx-sc-empty">暂无已保存方案，可将本月的常规班次和每周规则保存为方案。</p>}
    {error&&<p role="alert">{error}</p>}
    <div className="jx-sc-footer">{saving?<><button type="button" className="secondary" onClick={()=>{if(p.login)p.close();else setSaving(false);setError('')}}>返回</button>
    <button type="button" className="primary" disabled={!update&&!draft.trim()} onClick={()=>void run(async()=>{
      const n=update?p.active:draft.trim()
      if(!n||!update&&Object.hasOwn(p.saved,n))throw Error('请填写尚未使用的方案名称。')
      const value:SavedPlan=p.template(p.plan)
      if(included?.length)value.singles=monthly.filter(r=>included.includes(r.key)).map(r=>r.single!)
      await p.store(n,value,update?p.saved[n]:undefined);select(n);setSaving(false)
    })}>保存方案</button></>:applying?<><button type="button" className="secondary" onClick={()=>{setApplying(null);setError('')}}>返回</button>
    <button className="secondary" aria-label="应用到本月" data-jx-free="限免" aria-description="限免" type="button" disabled={applying.some(r=>r.selected&&!validDates(r))} onClick={()=>void run(async()=>{
      const current=applyScheduleTemplate(p.template(p.saved[key]),p.plan,p.month)
      await p.apply(key,materializeSingles(current,applying,p.month,p.workspace,p.employees));p.close()
    })}>应用到本月</button></>:<><button type="button" className="jx-sc-link" onClick={()=>{setIncluded(null);setSaving(true);setError('')}}>保存本月规则</button>
    {key&&<button type="button" className="jx-sc-link" onClick={()=>void run(async()=>{if(await p.confirmDelete(key))await p.store(key,null,p.saved[key])})}>删除方案</button>}
    <button type="button" className="secondary" onClick={p.close}>关闭</button>
    <button type="button" className="secondary" aria-label="应用到本月" data-jx-free="限免" aria-description="限免" disabled={!key||!!problem} onClick={()=>void run(async()=>{
      if(singleItems.length){setApplying(singleItems.map(item=>makeDraft(item,p.month)));return}
      await p.apply(key,applyScheduleTemplate(p.template(p.saved[key]),p.plan,p.month));p.close()
    })}>应用到本月</button></>}</div></fieldset>{editor&&p.renderEditor(editor,key)}</dialog>
}
