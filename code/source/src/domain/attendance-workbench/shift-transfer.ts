import { intersect, length, seconds, showTime, subtract, validDate, type Interval } from './time.ts'
import { setCalendarDate } from './calendar.ts'
import type { Rules, Employee, ShiftPoint } from './types.ts'

export type TransferPart = { span: Interval; units: number }
export type TransferForm = { from: string; to: string; whole: boolean; start: string; end: string; newStart: string; newEnd: string }
export type ShiftTransfer = TransferForm & { id: string; members: { id: string; out: TransferPart[]; add: TransferPart[] }[] }
export type TransferSchedule = { rules: Rules; rest: boolean; issue?: string; segments?: {kind:string;start:string;end:string}[] }
export const timeLabel=(n:number)=>showTime(n).replace(/:00$/,'').padEnd(5,'0')
export const spanLabel=(p:TransferPart)=>p.span.map(timeLabel).join('–')
export const partUnits=(p:TransferPart[])=>p.reduce((n,s)=>n+s.units,0)

/** 读取员工实际班次，扣掉午休和已有指定日期排休。 */
export function scheduledParts(day: TransferSchedule): TransferPart[] {
  if(day.rules.transferParts)return day.rules.transferParts
  if(day.rest)return []
  const r=day.rules, pts=r.points.map(p=>seconds(p.scheduled))
  const spans:Interval[]=r.mode==='four'?[[pts[0],pts[1]],[pts[2],pts[3]]]:r.lunch?.enabled?[[pts[0],seconds(r.lunch.start)],[seconds(r.lunch.end),pts[3]]]:[[pts[0],pts[3]]]
  return spans.flatMap(span=>{
    const work=day.segments?day.segments.filter(s=>s.kind==='work').map(s=>intersect(span,[seconds(s.start),seconds(s.end)])).filter(s=>s[1]>s[0]):[span]
    return work.map(piece=>({span:piece,units:length([piece])/length([span])/spans.length}))
  })
}
function clip(part:TransferPart,span:Interval):TransferPart{return {span,units:part.units*length([span])/length([part.span])}}
function cut(parts:TransferPart[],out:TransferPart[]){return parts.flatMap(p=>subtract(p.span,out.map(s=>s.span)).map(s=>clip(p,s)))}
function clash(parts:TransferPart[],incoming:TransferPart[]){return parts.some(p=>incoming.some(s=>length([intersect(s.span,p.span)])>0))}
function range(a:string,b:string):Interval{if(!a||!b)throw Error('请填全上班时间和下班时间。');const span:Interval=[seconds(a),seconds(b)];if(span[1]<=span[0])throw Error('下班时间须晚于上班时间。');return span}

/** 每名员工取自己的班次，全部验证通过后才生成成对的调整。 */
export function planTransfer(form:TransferForm,employees:Employee[],resolve:(e:Employee,d:string)=>TransferSchedule,id:string):ShiftTransfer {
  if(!employees.length)throw Error('请选择适用员工。')
  if(!validDate(form.from)||!validDate(form.to)||form.from.slice(0,7)!==form.to.slice(0,7))throw Error('请选择本月的两个日期。')
  if(form.from===form.to)throw Error('原排班和调整后的日期须不同。')
  const source=form.whole?null:range(form.start,form.end),target=form.whole?null:range(form.newStart,form.newEnd)
  const members=employees.map(e=>{
    const old=resolve(e,form.from),next=resolve(e,form.to)
    if(old.issue||next.issue)throw Error(e.name+' · '+(old.issue||next.issue))
    const parts=scheduledParts(old),dest=scheduledParts(next)
    if(!parts.length)throw Error(e.name+' · '+form.from+' 没有可调出的班次。')
    let out=parts,add=parts
    if(source&&target){
      out=parts.map(s=>({s,portion:intersect(s.span,source)})).filter(x=>length([x.portion])).map(x=>clip(x.s,x.portion))
      if(!out.length||out[0].span[0]!==source[0]||out.at(-1)!.span[1]!==source[1])throw Error(e.name+' · '+form.from+' 调出时间超出原排班。')
      if(out.length>1&&length([target])!==length([source]))throw Error('选中的原班包含多个时段，请分别调整各段的时长。')
      const offset=target[0]-source[0]
      add=out.map(s=>({units:s.units,span:out.length===1?target:[s.span[0]+offset,s.span[1]+offset]}))
    }
    if((form.whole&&dest.length)||clash(dest,add))throw Error(e.name+' · '+form.to+' 已有排班 '+dest.map(spanLabel).join('、')+'。')
    return {id:e.id,out,add}
  })
  return {...form,id,members}
}
/** 保留每段的来源权重，跨时长移动只改变计划工时。 */
export function transferPartsOnDate(base:TransferPart[],list:ShiftTransfer[],employee:string,date:string){
  let parts=base
  for(const r of list){
    if(r.from!==date&&r.to!==date)continue
    const move=r.members.find(p=>p.id===employee);if(!move)continue
    if(date===r.from){
      if(move.out.some(s=>length(parts.map(p=>intersect(s.span,p.span)))!==length([s.span])))throw Error('原排班已变化，请重新编辑临时调班。')
      parts=cut(parts,move.out)
    }else{
      if(clash(parts,move.add))throw Error('调入时段已有排班，请重新编辑临时调班。')
      parts=parts.concat(move.add).sort((a,b)=>a.span[0]-b.span[0])
    }
  }
  return parts
}
/** 校验项目恢复读入的双日计划，防止只恢复一侧或重复员工。 */
export function validateTransfers(list:ShiftTransfer[]|undefined){
  if(list===undefined)return
  if(!Array.isArray(list))throw Error('临时调班记录无效。')
  const ids=new Set<string>()
  for(const r of list){
    if(!r||!r.id||ids.has(r.id)||typeof r.whole!=='boolean'||!validDate(r.from)||!validDate(r.to)||r.from===r.to||r.from.slice(0,7)!==r.to.slice(0,7)||!Array.isArray(r.members)||!r.members.length)throw Error('临时调班日期或编号无效。')
    ids.add(r.id)
    const staff=new Set<string>()
    for(const m of r.members){
      if(!m||!m.id||staff.has(m.id))throw Error('临时调班员工无效。')
      staff.add(m.id)
      for(const parts of [m.out,m.add]){
        if(!Array.isArray(parts)||!parts.length)throw Error('调班时段不能为空。')
        let end=-1
        for(const p of parts){if(!p||!Array.isArray(p.span)||p.span.length!==2||!p.span.every(Number.isInteger)||p.span[0]<0||p.span[1]>86399||p.span[0]<end||p.span[0]>=p.span[1]||!Number.isFinite(p.units)||p.units<=0)throw Error('调班时段无效。');end=p.span[1]}
      }
      if(Math.abs(partUnits(m.out)-partUnits(m.add))>1e-8)throw Error('临时调班两侧天数不一致。')
    }
  }
}
const asClock=(s:number)=>showTime(Math.max(0,Math.min(86399,Math.round(s))))
/** 将取卡窗口随边界平移，整班采用原模式；单段使用一对上下班卡。 */
export function rulesForParts(base:Rules,parts:TransferPart[],date:string):Rules{
  const r=setCalendarDate(base,date,!parts.length)
  if(!parts.length)return {...r,transferParts:[]}
  const first=parts[0].span[0],last=parts.at(-1)!.span[1]
  const clockPoint=(t:number,p:ShiftPoint):ShiftPoint=>{const d=t-seconds(p.scheduled);return {scheduled:asClock(t),from:asClock(seconds(p.from)+d),to:asClock(seconds(p.to)+d)}}
  const points=[...base.points] as Rules['points']
  points[0]=clockPoint(first,base.points[0]);points[3]=clockPoint(last,base.points[3])
  const lunch=parts.length===2&&parts[0].span[1]<parts[1].span[0]
  let noonFrom=base.noonFrom,noonTo=base.noonTo
  if(lunch){
    const a=parts[0].span[1],b=parts[1].span[0]
    points[1]=clockPoint(a,base.points[1]);points[2]=clockPoint(b,base.points[2])
    noonFrom=asClock(Math.max(first+1,Math.min(a,seconds(base.noonFrom)+a-seconds(base.points[1].scheduled))))
    noonTo=asClock(Math.min(last-1,Math.max(b,seconds(base.noonTo)+b-seconds(base.points[2].scheduled))))
    points[0].to=asClock(Math.min(seconds(points[0].to),seconds(noonFrom)-1))
    points[3].from=asClock(Math.max(seconds(points[3].from),seconds(noonTo)+1))
  }
  return {...r,mode:lunch?base.mode:'two',points,noonFrom,noonTo,gapMinutes:Math.min(r.gapMinutes,Math.max(1,Math.floor((seconds(noonTo)-seconds(noonFrom))/60))),lunch:lunch?{enabled:true,start:points[1].scheduled,end:points[2].scheduled}:undefined,transferParts:parts}
}
export function adjustedDay<T extends TransferSchedule>(day:T,list:ShiftTransfer[]|undefined,id:string,date:string):T{
  if(day.issue||!list?.some(r=>(r.from===date||r.to===date)&&r.members.some(m=>m.id===id)))return day
  try{
    const parts=transferPartsOnDate(scheduledParts(day),list,id,date)
    const originalBands=scheduledParts({...day,rest:false})
    const rules=rulesForParts(day.rules,parts,date)
    rules.transferRest=cut(originalBands,parts).map(p=>p.span)
    return {...day,segments:undefined,rules,rest:!parts.length,reason:'临时调班',basis:'临时调班'}
  }catch(e){return {...day,issue:e instanceof Error?e.message:'调班冲突'}}
}

/** 按原班段的天数份额汇总，以免两个半天各算成一个工作日。沿用核对、假别和缺卡分类。 */
export function transferDayCounts<D extends {workingIntervals:Interval[];dayRules?:Rules},W>(day:D,w:W,halves:Interval[],original:(d:D,w:W)=>{counts:number[];pending:number[]}) {
  const parts=day.dayRules?.transferParts
  if(!parts?.length)return original(day,w)
  const planned=partUnits(parts),counts=Array<number>(13).fill(0),pending:number[]=[]
  counts[0]=planned;counts[11]=Math.max(0,1-planned)
  halves.forEach((span,i)=>{
    const units=parts.reduce((sum,p)=>sum+p.units*length([intersect(span,p.span)])/length([p.span]),0)
    if(!units)return
    const active=day.workingIntervals.map(s=>intersect(s,span)).filter(s=>s[1]>s[0])
    if(!active.length){counts[11]+=units;return}
    const result=original({...day,workingIntervals:active},w)
    for(let k=1;k<counts.length;k++){if(k!==11)counts[k]+=result.counts[k]*units*2}
    if(result.pending.includes(i))pending.push(i)
  })
  return {counts,pending}
}

type MatrixDay=import('./types.ts').DayResult
/** 临时调班可能让同一员工每天的段数不同，月表和导出按相同时间段对齐。 */
export function transferMatrixRows(index:Map<string,MatrixDay>,employee:string,dates:string[]){
  const days=dates.map(date=>index.get(employee+'|'+date)).filter((day):day is MatrixDay=>!!day)
  if(!days.some(d=>d.dayRules?.transferParts!==undefined))return (days[0]?.sessions||[]).map(s=>({label:s.label as string,span:undefined as Interval|undefined}))
  const unique=new Map<string,Interval>()
  for(const day of days)for(const s of day.sessions)unique.set(s.scheduled.join('/'),s.scheduled)
  return [...unique.values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]).map(span=>({span,label:span.map(timeLabel).join('–')}))
}
export function transferMatrixCell(day:MatrixDay,row:{span?:Interval},index:number){
  const span=row.span
  const position=span?day.sessions.findIndex(s=>s.scheduled[0]===span[0]&&s.scheduled[1]===span[1]):index
  return {session:day.sessions[position],position,empty:span&&!day.workingIntervals.some(s=>length([intersect(s,span)])>0)?'休':'—'}
}
export function detailSessionLabels(days:MatrixDay[]){
  const count=days.reduce((n,d)=>Math.max(n,d.sessions.length),0)
  if(count>2)return Array.from({length:count},(_,i)=>'时段 '+(i+1))
  return count===2?(days.some(d=>d.sessions.length===1)?['上午 / 全天','下午']:['上午','下午']):['全天']
}
