import { createPortal } from 'react-dom'
import { useMemo } from 'react'
import type { AttendanceSource, AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'
import { resolveSchedule, type Roster, type Schedule } from '../domain/attendance-workbench/roster'
import { calculateWorkbench } from '../domain/attendance-workbench/calculate'
import './roster-preview.css'

export type PreviewDay={employee:Employee; date:string; schedule:Schedule}
export function scheduleTime(s: Schedule) {
  if (s.issue) return '待修正'
  if (s.rest) return s.scheduledRest ? '全天排休':'休息日'
  if (s.segments) return s.segments.map(row=>(row.kind==='work'?'上班 ':'排休 ')+row.start+'–'+row.end).join('、')
  const time=(idx:number)=>s.rules.points[idx].scheduled.replace(/^(\d\d:\d\d):00$/,'$1')
  return (s.label || '常规班')+' '+time(0)+'–'+time(3)
}
function matchPerson(employee:Employee,days:PreviewDay[]) {
  const issues=days.filter(day=>day.schedule.issue)
  const work=days.filter(d=>!d.schedule.issue&&!d.schedule.rest)
  const labels=new Set(work.map(d=>scheduleTime(d.schedule)))
  const basis=new Set(work.map(d=>d.schedule.basis))
  const varied=days.some(d=>d.schedule.segments||d.schedule.rest!==d.schedule.rules.restWeekdays.includes(new Date(d.date+'T00:00:00Z').getUTCDay()))||labels.size>1
  const label=issues.length?'待修正':varied&&work.length?'按日期排班':work.length?scheduleTime(work[0].schedule):days.every(d=>d.schedule.scheduledRest)?'全天排休':'休息日'
  const signature=JSON.stringify(days.map(({schedule:s})=>[scheduleTime(s),s.segments,s.issue,s.rest?'':s.reason,s.rest?null:s.rules.points.map(p=>p.scheduled)]))
  return {employee,issues,label,signature,basis:issues[0]?.schedule.issue || (basis.size>1?'多条规则':work[0]?.schedule.basis||'工作日历')}
}
export function RosterPreview({source,workspace,month,fileName,name,rows,plan,previous,dept,selectDept,receipt,manage,edit,details,locate,showIssues,back,apply,disabled,busy}:{
 source:AttendanceSource;workspace:AttendanceWorkspace;month:string;fileName:string;name:string;rows:PreviewDay[];plan:Roster;previous?:Roster;
 dept:string|null;selectDept:(d:string|null)=>void;receipt:string;manage:()=>void;edit:()=>void;details:(p:Employee)=>void;
 locate:(d:PreviewDay)=>void;showIssues:()=>void;back:()=>void;apply:()=>void;disabled:boolean;busy:boolean
}) {
 const people=useMemo(()=>source.employees.map(person=>matchPerson(person,rows.filter(d=>d.employee.id===person.id))),[source,rows])
 const old=useMemo(()=>{
   const result=new Map<string,ReturnType<typeof matchPerson>>()
   if(previous)for(const person of source.employees){
     const days=rows.filter(d=>d.employee.id===person.id).map(d=>({...d,schedule:resolveSchedule({...workspace,roster:{name,plan:previous}},person,d.date)}))
     result.set(person.id,matchPerson(person,days))
   }
   return result
 },[source,rows,workspace,name,previous])
 const changed=people.filter(p=>old.has(p.employee.id)&&old.get(p.employee.id)?.signature!==p.signature)
 const issues=people.flatMap(p=>p.issues), departments=[...new Set(source.employees.map(p=>p.department))]
 const pending=useMemo(()=>{try{return {count:issues.length?0:calculateWorkbench(source,month,{...workspace,roster:{name,plan}}).filter(r=>r.pending).length,error:''}}
   catch(e){return {count:0,error:e instanceof Error?e.message:String(e)}}},[issues.length,source,month,workspace,name,plan])
 const filtered=people.filter(p=>dept===null||p.employee.department===dept)
 return <><span hidden className="roster-preview-marker"/>{createPortal(<div className="ar-page ar-preview">
  <header className="ar-top"><a className="ar-brand" href="#/"><b>JX</b> TOOLS</a><nav aria-label="工具"><button aria-current="page" onClick={back}>考勤</button><a href="#/cleaning">数据清洗</a></nav><span className="ar-local">本地处理</span></header>
  <main className="ar-main"><h1>考勤规则复用预览</h1><p className="sub">核对各部门人数和每位员工匹配的班次。</p>
   <ol className="stepbar">{['导入考勤','确认规则','核对与补充','预览并导出'].map((step,i)=><li key={step} aria-current={i===1?'step':undefined}><b>{i+1}</b>{step}</li>)}</ol>
   <section className="summary"><span className="ar-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M5 3h9l5 5v13H5zM14 3v6h5M8 12h8M8 15h6"/></svg></span>
    <div><strong>{name || '当前考勤规则'}</strong><p className="meta">{fileName}<span aria-hidden="true">·</span>{month.slice(0,4)}年{Number(month.slice(5))}月</p></div>
    <div className="rule-actions"><button className="text" onClick={manage}>查看规则</button><button onClick={edit}>编辑规则</button></div></section>
   {receipt&&<div className="receipt" role="status"><b>{receipt}</b>{changed.length?'本次班次匹配有 '+changed.length+' 人变化。':'本次人员匹配结果相同。'}</div>}
   {!!issues.length&&<div className="notice" role="alert"><div><b>{issues.length} 条排班异常</b>{issues[0].employee.name} ·{issues[0].date} ·{issues[0].schedule.issue}</div>
    <button onClick={()=>issues.length===1?locate(issues[0]):showIssues()}>{issues.length===1?'定位并修改':'查看异常'}</button></div>}
   <div className="pair"><section className="ar-card"><div className="head"><h2>部门汇总</h2><small>{departments.filter(Boolean).length} 个部门</small></div><div className="list">
    {[null,...departments].map(d=>{const members=d===null?people:people.filter(p=>p.employee.department===d),invalid=members.filter(p=>p.issues.length).length
      return <button key={JSON.stringify(d)} className="dept" aria-pressed={d===dept} onClick={()=>selectDept(d)}><span><b>{d===null?'全部部门':d||'未提供部门'}</b><b>{members.length} 人</b></span><small>已匹配 {members.length-invalid} 人{invalid?' · 待修正 '+invalid+' 人':''}</small></button>})}</div></section>
    <section className="ar-card"><div className="head"><h2>人员明细</h2><small>{dept===null?'全部部门':dept||'未提供部门'} · {filtered.length} 人</small></div>
    <div className="tablewrap"><table><thead><tr>{['姓名 / 工号','部门','匹配班次','匹配依据','操作'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{filtered.map(p=>{
      const prior=old.get(p.employee.id),diff=prior&&prior.signature!==p.signature
      return <tr key={p.employee.id}><td className="person"><b>{p.employee.name}</b><small>{p.employee.id}</small></td><td>{p.employee.department||'—'}</td><td className={diff?'changed':''}>{p.label}{diff&&!p.issues.length&&p.label!=='按日期排班'&&<small className="was">原：{prior.label} · {prior.basis}</small>}</td>
      <td>{p.basis}</td><td><button className="text" onClick={()=>p.issues.length?locate(p.issues[0]):details(p.employee)}>{p.issues.length?'定位并修改':'查看'}</button></td></tr>})}</tbody></table></div></section>
   </div><footer className="bar"><p>{issues.length?'修正排班异常后可进入人工核对。':pending.error||<><span className="ok"><i/>{'全部 '+people.length+' 人已匹配班次'}</span> {pending.count?'另有 '+pending.count+' 条打卡记录待人工核对。':'打卡记录已核对。'}</>}</p>
   <div className="actions"><button disabled={busy} onClick={back}>返回规则</button><button className="primary" disabled={disabled||busy||!!issues.length||!!pending.error} onClick={apply}>进入人工核对</button></div></footer>
  </main></div>,document.body)}</>
}
