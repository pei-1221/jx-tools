import { useState } from 'react'
import type { PreviewDay } from './RosterPreview'
import { rosterSpans } from '../domain/attendance-workbench/roster-segments'
import { hours, length, showTime } from '../domain/attendance-workbench/time'
import { RosterDialog } from './RosterDialog'

export function DateHours({ days,date,close }:{days:PreviewDay[];date:string;close:()=>void}) {
  const [person,select]=useState('')
  const rows=days.filter(d=>d.date===date && !d.schedule.issue && d.schedule.segments).map(({employee,schedule})=>{
    const pieces=schedule.rest?[]:rosterSpans(schedule.segments!,schedule.rules)
    const sum=(kind:'work'|'rest')=>length(pieces.filter(s=>s.kind===kind).map(s=>s.span))
    return {employee,pieces,work:sum('work'),rest:sum('rest')}
  })
  const row=rows.find(r=>r.employee.id===person)
  return <RosterDialog title={row?row.employee.name+' · '+person:'指定日期工时预览'} close={close}>
    <p>{date}</p><div className="tablewrap"><table><thead><tr>{(row?['时段类型','有效时间','工时']:['姓名 / 工号','排班上班','排休工时','应出勤','操作']).map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{row?row.pieces.map((r,i)=><tr key={i}><td>{r.kind==='work'?'上班':'排休'}</td><td>{r.span.map(n=>showTime(n).replace(/:00$/,'')).join('–')}</td><td>{hours(length([r.span]))} 小时</td></tr>):
        rows.map(r=><tr key={r.employee.id}><td>{r.employee.name} · {r.employee.id}</td><td>{hours(r.work)} 小时</td><td>{hours(r.rest)} 小时</td><td>{hours(r.work+r.rest)} 小时</td><td><button className="text" onClick={()=>select(r.employee.id)}>查看</button></td></tr>)}</tbody></table></div>
    <div className="actions">{row&&<button onClick={()=>select('')}>返回工时预览</button>}<button className="primary" onClick={close}>返回人员明细</button></div>
  </RosterDialog>
}
