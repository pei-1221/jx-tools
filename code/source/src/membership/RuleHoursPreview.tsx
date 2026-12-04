import { matchesEmployee, scopeNames, type RuleRow } from './roster-list'
import { useState } from 'react'
import type { Employee, AttendanceWorkspace } from '../domain/attendance-workbench/types'
import { resolveSchedule, weekdays, type Scope, type Roster } from '../domain/attendance-workbench/roster'
import { hours, length, type Interval } from '../domain/attendance-workbench/time'
import { rosterSpans } from '../domain/attendance-workbench/roster-segments'
import { workSegments } from '../domain/attendance-workbench/day-schedule'
import { RosterDialog } from './RosterDialog'

export type RuleSlot = Scope & {period:'regular'|'week'|'date';when:string}
type Pieces = {kind:'work'|'rest';span:Interval}[]

/** 只预览选中行及其继承项，其他同日部门规则不能混入；日期、午休与四卡均使用现有解析器。 */
export function RuleHoursPreview({ slot, index, row, plan, workspace, employees, dates, close, pieces }: {
  slot: RuleSlot; index:number; row?:RuleRow; plan:Roster; workspace:AttendanceWorkspace; employees:Employee[]; dates:string[]; close:()=>void
  pieces?:(schedule:ReturnType<typeof resolveSchedule>)=>Pieces
}) {
  const scopes=row?.scopes ?? [slot], selected=new Set(row?.indices ?? [index])
  const inScope = employees.filter(person=>scopes.some(scope=>matchesEmployee(scope,person)))
  const choices = dates.filter(date=>slot.period==='date'?date===slot.when:slot.period==='week'?Number(slot.when)===new Date(date+'T00:00:00Z').getUTCDay():true)
  const scopedPlan: Roster = slot.period==='regular'
    ? {groups:plan.groups.filter((_,i)=>selected.has(i)),adjustments:[]}
    : {groups:plan.groups,adjustments:plan.adjustments.filter((a,i)=>selected.has(i) || (slot.period==='date' && a.period==='week') || (a.period===slot.period && a.when===slot.when && slot.by!=='all' && (a.by==='all'||slot.by==='employee'&&a.by==='department')))}
  const current = {...workspace,roster:{name:'',plan:scopedPlan}}
  const [date,setDate]=useState(()=>choices.find(d=>inScope[0]&&!resolveSchedule(current,inScope[0],d).rest)||choices[0]||'')
  const [person,setPerson]=useState('')
  const rows=inScope.map(employee=>{
    const s=resolveSchedule(current,employee,date)
    const list:Pieces=s.issue||s.rest?[]:pieces?pieces(s):s.segments?rosterSpans(s.segments,s.rules):workSegments(s.rules).map(span=>({kind:'work',span}))
    const amount=(kind:'work'|'rest')=>length(list.filter(p=>p.kind===kind).map(p=>p.span))
    return {employee,list,work:amount('work'),rest:amount('rest'),issue:s.issue}
  })
  const detail=rows.find(r=>r.employee.id===person)
  const clock=(s:number)=>[Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':').replace(/:00$/,'')
  return <RosterDialog title="工时预览" close={close}>
    <p><strong>{scopes.map(scopeNames(employees)).join('、')}</strong> · {slot.period==='date'?slot.when:slot.period==='week'?'每'+weekdays[Number(slot.when)]:'常规工作日'}</p>
    {slot.period!=='date' && <label>预览日期 <select value={date} onChange={e=>{setDate(e.target.value);setPerson('')}}>{choices.map(d=><option key={d}>{d}</option>)}</select></label>}
    <div className="jx-rule-hours"><table>{detail?<><caption>{detail.employee.name} · {detail.employee.id}</caption><thead><tr><th>时段类型</th><th>有效时间</th><th>工时</th></tr></thead><tbody>{detail.list.map((p,i)=><tr key={i}><td>{p.kind==='work'?'上班':'排休'}</td><td>{p.span.map(clock).join('–')}</td><td>{hours(length([p.span]))} 小时</td></tr>)}</tbody></>:<><thead><tr>{['姓名 / 工号','排班上班','排休工时','合计','操作'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.employee.id}><td>{r.employee.name} · {r.employee.id}</td>{r.issue?<td colSpan={4}>{r.issue}</td>:<><td>{hours(r.work)} 小时</td><td>{hours(r.rest)} 小时</td><td>{hours(r.work+r.rest)} 小时</td><td><button type="button" className="text" onClick={()=>setPerson(r.employee.id)}>查看</button></td></>}</tr>)}</tbody></>}</table></div>
    {!rows.length && <p>本批数据没有匹配此范围的员工。</p>}
    <div className="actions"><button type="button" onClick={detail?()=>setPerson(''):close}>{detail?'返回工时预览':'返回规则'}</button></div>
  </RosterDialog>
}
