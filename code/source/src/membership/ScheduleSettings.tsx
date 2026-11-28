import * as React from 'react'
import type { AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'
import type { Roster, ShiftGroup, Scope } from '../domain/attendance-workbench/roster'
import type { ShiftTransfer } from '../domain/attendance-workbench/shift-transfer'

type Saved = Roster | ShiftGroup[]
type Row = { key:string; kind:string; monthly:boolean; scope:string; when:string; summary:string; detail?:string; actions?:Actions }
type Actions = { copy:()=>void; edit:()=>void; remove:()=>void }
type Entry = { slot:Scope & {period:'regular'|'week'|'date';when:string}; indices:number[]; scopes:Scope[] }
type CardProps = {
  rows:Row[]; saved:Record<string,Saved>; active:string; plan:Roster; month:string
  disabled:boolean; login?:()=>void; add:()=>void
  template:(v:Saved)=>Roster; describe:(v:Roster)=>Row[]
  apply:(name:string,plan:Roster)=>Promise<void>
  store:(name:string,value:Roster|null,previous:Saved|undefined)=>Promise<void>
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
      scope:r.scopes.map(scope).join('、'),monthly:period==='date',
      when:period==='regular'?'常规工作日':period==='week'?'每周'+'日一二三四五六'[Number(when)]:date(when),
      summary:description.summary,detail:description.issue||description.detail,actions:ruleActions?.(r)}
  })
  for(const move of plan.transfers??[]){
    const bands=move.bands??[move]
    rows.push({key:'transfer-'+move.id,kind:'临时调班',scope:move.members.map(m=>person(m.id)).join('、'),
      monthly:true,when:date(move.from)+' → '+date(move.to),summary:move.whole?'整班调动':bands.map(b=>b.start+'–'+b.end+' → '+b.newStart+'–'+b.newEnd).join('、'),actions:transferActions?.(move)})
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
    <div className="jx-sc-head"><h2>考勤排班设置</h2><div>{props.login?<button type="button" onClick={props.login}>登录使用</button>:<>
      <button className="secondary" type="button" disabled={props.disabled} onClick={()=>setOpen(true)}>排班方案</button>
      <button type="button" className="primary" disabled={props.disabled} onClick={props.add}>新增规则</button></>}</div></div>
    {!props.login && [false,true].map(monthly=>{
      const rows=props.rows.filter(r=>r.monthly===monthly)
      return <details key={String(monthly)} open className="jx-sc-group"><summary>{monthly?'仅本月生效的安排':'可存入方案的规则'} <small>{rows.length} 项</small></summary>
        {rows.length?<table><thead><tr>{['规则类型','适用范围','生效日期','班次安排','操作'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
          {rows.map(r=><tr key={r.key}><td>{r.kind}</td><td>{r.scope}</td><td>{r.when}</td><td>{r.summary}{r.detail&&<small>{r.detail}</small>}</td>
          <td><div className="jx-sc-ops">{r.actions&&(['copy','edit','remove'] as const).map((k,i)=><button type="button" key={k} disabled={props.disabled} onClick={r.actions?.[k]}>{['复制','编辑','删除'][i]}</button>)}</div></td></tr>)}
        </tbody></table>:<p className="jx-sc-empty">{monthly?'本月暂无单次安排':'暂无常规或每周规则'}</p>}</details>})}
    {open&&!props.login&&<PlanDialog {...props} close={()=>setOpen(false)}/>}
  </section>
}

/** 浏览方案只改变选中状态，点击应用或保存才写入当前项目或账号。 */
function PlanDialog(p:CardProps & {close:()=>void}){
  const dialog=React.useRef<HTMLDialogElement>(null), lock=React.useRef(false)
  const [selected,select]=React.useState(p.active),[saving,setSaving]=React.useState(false),[update,setUpdate]=React.useState(false)
  const [draft,setDraft]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('')
  const keys=Object.keys(p.saved),key=keys.includes(selected)?selected:keys[0],active=Object.hasOwn(p.saved,p.active)
  React.useEffect(()=>{const el=dialog.current;el?.showModal();return ()=>el?.close()},[])
  async function run(fn:()=>Promise<void>){if(lock.current||p.disabled)return;lock.current=true;setBusy(true);setError('')
    try{await fn()}catch(err){setError(err instanceof Error?err.message:'操作失败，请重试。')}finally{lock.current=false;setBusy(false)}}
  let preview:Row[]=[],problem=''
  if(!saving&&key)try{preview=p.describe(p.template(p.saved[key]))}catch(e){problem=e instanceof Error?e.message:'方案格式无效。'}
  return <dialog className="jx-sc-dialog" ref={dialog} aria-label="排班方案" onCancel={e=>{e.preventDefault();if(!lock.current)p.close()}}>
    <div className="jx-sc-head"><h2>排班方案</h2><button type="button" className="secondary" disabled={busy} aria-label="关闭" onClick={p.close}>×</button></div>
    <fieldset disabled={busy||p.disabled}>
    {saving?<div className="jx-sc-save"><div><label><input type="radio" checked={!update} onChange={()=>setUpdate(false)}/>另存为新方案</label>
    {active&&<label><input type="radio" checked={update} onChange={()=>setUpdate(true)}/>更新正在使用的方案</label>}</div>
    <label>方案名称<input type="text" maxLength={60} value={update?p.active:draft} disabled={update} onChange={e=>setDraft(e.target.value)}/></label>
    <small>只保存常规班次和每周重复规则。</small></div>:key?<div className="jx-sc-plans"><aside><h3>已保存方案</h3>{keys.map(n=><button key={n} type="button" aria-pressed={key===n} onClick={()=>{select(n);setError('')}}>{n}{p.active===n&&<small>本月使用中</small>}</button>)}</aside>
    <div className="jx-sc-detail"><h3>{key}</h3>{problem?<p role="alert">{problem}</p>:preview.map(r=><div key={r.key}><strong>{r.kind} · {r.scope}</strong><small>{r.when}</small>{r.summary}<small>{r.detail}</small></div>)}
    <small>应用时保留本月的指定日期排班和临时调班。</small></div></div>:<p className="jx-sc-empty">暂无已保存方案，可将本月的常规班次和每周规则保存为方案。</p>}
    {error&&<p role="alert">{error}</p>}
    <div className="jx-sc-footer">{saving?<><button type="button" className="secondary" onClick={()=>{setSaving(false);setError('')}}>返回</button>
    <button type="button" className="primary" disabled={!update&&!draft.trim()} onClick={()=>void run(async()=>{
      const n=update?p.active:draft.trim()
      if(!n||!update&&Object.hasOwn(p.saved,n))throw Error('请填写尚未使用的方案名称。')
      await p.store(n,p.template(p.plan),update?p.saved[n]:undefined);select(n);setSaving(false)
    })}>保存方案</button></>:<><button type="button" className="jx-sc-link" onClick={()=>{setSaving(true);setError('')}}>保存本月规则</button>
    {key&&<button type="button" className="jx-sc-link" onClick={()=>void run(async()=>{if(await p.confirmDelete(key))await p.store(key,null,p.saved[key])})}>删除方案</button>}
    <button type="button" className="secondary" onClick={p.close}>关闭</button>
    <button type="button" className="primary" disabled={!key||!!problem} onClick={()=>void run(async()=>{
      await p.apply(key,applyScheduleTemplate(p.template(p.saved[key]),p.plan,p.month));p.close()
    })}>应用到本月</button></>}</div></fieldset></dialog>
}
