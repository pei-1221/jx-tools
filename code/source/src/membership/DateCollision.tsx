import type { Adjustment, Roster } from '../domain/attendance-workbench/roster'
import { scopeText } from '../domain/attendance-workbench/roster'
import { adjustmentSummary } from './roster-list'
import { RosterDialog } from './RosterDialog'

export type Collision = { next:Roster; from:string; incoming:Adjustment; existing:Adjustment[] }
function Arrangement({ entry }: {entry:Adjustment}) {
  return <div><p>{adjustmentSummary(entry)}</p>{entry.segments?.map((s,i)=>s.kind==='work'&&
    <small key={i}>下班取卡 {s.end}–{s.until||s.end}</small>)}</div>
}
export function DateCollision({ data,back,keep,replace,busy }: {
  data:Collision; back:()=>void; keep:()=>void; replace:()=>void; busy:boolean
}) {
  return <RosterDialog title="该日期已有规则" close={back} busy={busy}>
    <p className="move-context">{scopeText(data.incoming)} · {data.incoming.when}</p>
    <section className="move-arrangement"><strong>目标日期已有安排</strong>{data.existing.map((row,i)=><Arrangement key={i} entry={row}/>)}</section>
    <section className="move-arrangement"><strong>从 {data.from} 移入的安排</strong><Arrangement entry={data.incoming}/></section>
    <div className="actions move-actions"><button data-roster-focus type="button" disabled={busy} onClick={back}>返回编辑</button>
      <button type="button" disabled={busy} onClick={keep}>保留两天原安排</button>
      <button type="button" className="primary" disabled={busy} onClick={replace}>采用移入安排</button></div>
  </RosterDialog>
}
