import type { AttendanceSource, AttendanceWorkspace, DayResult, Employee, Rules, Supplement } from './types.ts'
import { intersect, length, seconds, showTime, subtract, type Interval } from './time.ts'
import { partUnits, rulesForParts } from './shift-transfer.ts'
type Calculate=(s:AttendanceSource,m:string,w:AttendanceWorkspace,only?:string[])=>DayResult[]
/** 原班被切成多个独立打卡段时，逐段复用本模块的取卡、核假和宽限逻辑。 */
export function multiTransferDay(source:AttendanceSource,employee:Employee,date:string,r:Rules,w:AttendanceWorkspace,calculate:Calculate,counts:(d:DayResult,w:AttendanceWorkspace)=>{counts:number[];pending:number[]}):DayResult {
  const parts=r.transferParts!,daySource={...source,employees:[employee],punches:source.punches.filter(p=>p.employee===employee.id&&p.date===date)}
  const notes=w.supplements.filter(n=>n.employee===employee.id&&n.date===date)
  const rows=parts.map((part,i)=>{
    const rules=rulesForParts(r,[part],date)
    const lo=i?Math.floor((parts[i-1].span[1]+part.span[0])/2)+1:0,hi=i+1<parts.length?Math.floor((part.span[1]+parts[i+1].span[0])/2):86399
    const supplements=notes.flatMap((n):Supplement[]=>{
      if(n.type==='补卡'){const t=seconds(n.start);return t>=lo&&t<=hi?[n]:[]}
      if(n.type==='加班')return []
      const span=intersect([seconds(n.start),seconds(n.end)],part.span)
      return length([span])?[{...n,start:showTime(span[0]),end:showTime(span[1])}]:[]
    })
    const scoped={...w,roster:undefined,punchOverrides:[],rules,supplements}
    const slice={...daySource,punches:daySource.punches.filter(p=>p.seconds>=lo&&p.seconds<=hi)}
    const day=calculate(slice,date.slice(0,7),scoped,[date])[0]
    day.dayRules=rules;return {day,counts:counts(day,scoped).counts}
  })
  const day=rows[0].day
  const sum=(key:'workedSeconds'|'expectedSeconds'|'recognizedSeconds'|'businessSeconds'|'absenceSeconds'|'leaveSeconds'|'lateSeconds'|'earlySeconds'|'confirmedSegments')=>rows.reduce((n,v)=>n+v.day[key],0)
  const issues=[...new Set(rows.flatMap(v=>v.day.issues))]
  if(w.punchOverrides?.some(p=>p.employee===employee.id&&p.date===date))issues.push('调班后打卡时段已变更，请重新核对人工选卡')
  const sessions=rows.flatMap(q=>q.day.sessions)
  const punches=rows.flatMap(q=>q.day.punches).sort((a,b)=>a.seconds-b.seconds)
  const used=new Set(sessions.flatMap(s=>s.selected.map(p=>p?.id))),stats=day.leaveByTypeSeconds,workingIntervals=rows.flatMap(v=>v.day.workingIntervals)
  const leaveByTypeSeconds={...stats}
  for(const key of Object.keys(stats) as (keyof typeof stats)[])leaveByTypeSeconds[key]=rows.reduce((v,s)=>v+s.day.leaveByTypeSeconds[key],0)
  let overtimeSeconds=0
  for(const n of notes.filter(n=>n.type==='加班')){
    const a=seconds(n.start),b=seconds(n.end),evidence=punches.filter(p=>p.seconds>=a&&p.seconds<=b)
    if(evidence.length<2||evidence[0].seconds===evidence.at(-1)!.seconds){issues.push('登记加班缺少起止打卡依据');continue}
    const actual:Interval=[evidence[0].seconds,evidence.at(-1)!.seconds]
    overtimeSeconds+=length(subtract(actual,parts.map(p=>p.span)))
    if(actual[0]>a||actual[1]<b)issues.push('加班登记与打卡未完整覆盖，仅列有据时长')
  }
  const merged=rows[0].counts.map((_,k)=>rows.reduce((v,s)=>v+s.counts[k],0))
  merged[11]=Math.max(0,1-partUnits(parts))+rows.reduce((n,v,i)=>n+Math.max(0,v.counts[11]-(1-parts[i].units)),0)
  const statuses=[...new Set(rows.flatMap(s=>s.day.statuses))]
  if(overtimeSeconds&&!statuses.includes('加班'))statuses.push('加班')
  if(issues.length&&!statuses.includes('待核对'))statuses.push('待核对')
  return {...day,sessions,dayRules:r,transferCounts:merged,notes,punches,workingIntervals,selected:[sessions[0].selected[0],null,null,sessions.at(-1)!.selected[1]],unused:punches.filter(p=>!used.has(p.id)).map(p=>({punch:p,reason:'调班时段未采用的原始打卡'})),issues,statuses,pending:!!issues.length,rest:!workingIntervals.length,expectedSeconds:sum('expectedSeconds'),workedSeconds:sum('workedSeconds'),recognizedSeconds:sum('recognizedSeconds'),businessSeconds:sum('businessSeconds'),absenceSeconds:sum('absenceSeconds'),leaveSeconds:sum('leaveSeconds'),leaveByTypeSeconds,overtimeSeconds,lateSeconds:sum('lateSeconds'),earlySeconds:sum('earlySeconds'),confirmedSegments:sum('confirmedSegments')}
}
/** 曾经安排上班、调出后排休的时刻出现额外原卡时，继续提示人工核对。 */
export function checkTransferRest(day:DayResult,r:Rules){
  if(!r.transferRest?.length||!day.unused.some(({punch})=>r.transferRest!.some(([a,b])=>punch.seconds>=a&&punch.seconds<=b)))return day
  const issue='调班排休时段有打卡，待人工审核'
  if(!day.issues.includes(issue))day.issues.push(issue)
  day.pending=true;if(!day.statuses.includes('待核对'))day.statuses.push('待核对')
  return day
}
