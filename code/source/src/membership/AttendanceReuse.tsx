import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAccount } from '../account/context'
import { confirmAttendanceAction } from '../attendance/attendanceWindows'
import { currentSpace, reuseTemplates, sameSpace } from '../domain/local-project'
import { monthDates, seconds, showTime } from '../domain/attendance-workbench/time'
import { workSegments } from '../domain/attendance-workbench/day-schedule'
import { rosterSpans, validateRosterSegments, type RosterSegment } from '../domain/attendance-workbench/roster-segments'
import { resolveSchedule, scopeText, templateRoster, validateRoster, weekdays } from '../domain/attendance-workbench/roster'
import type { Adjustment, Roster, Schedule, Scope, ShiftGroup } from '../domain/attendance-workbench/roster'
import type { AttendanceSource, AttendanceWorkspace, Employee, Rules } from '../domain/attendance-workbench/types'
import type { ShiftTransfer } from '../domain/attendance-workbench/shift-transfer'
import { RuleScopePicker, sameScope } from './RuleScopePicker'
import { RuleHoursPreview, type RuleSlot } from './RuleHoursPreview'
import { RosterDialog as Sheet } from './RosterDialog'
import { ShiftTransferFields } from './ShiftTransferDialog'
import { RosterRuleList, type RosterRuleRef } from './RosterRuleList'
import { RosterPlansDialog } from './RosterPlansDialog'
import './attendance-reuse.css'

type Saved = Roster | ShiftGroup[]
type Target = { employee: Employee; date: string; schedule: Schedule }
type Edit = Scope & {
  period: 'regular'|'week'|'date'; when: string; start: string; end: string; rest: boolean
  index?: number; copy?: boolean; replace?: number[]; segments?: RosterSegment[]
  restWeekdays?: number[]; lunch?: Rules['lunch']; noon?: [string,string]
}
type Props = {
  inspect?: boolean; closeInspector?: () => void; source: AttendanceSource; workspace: AttendanceWorkspace
  month: string; disabled: boolean; onApply: (w: AttendanceWorkspace) => Promise<void>
  onDraft?: (w: AttendanceWorkspace) => Promise<void> | void; onIssuesChange?: (blocked: boolean) => void
}
const all: Scope = {by:'all',value:''}

export function AttendanceReuse(props:Props) {
  const {user, space, login} = useAccount()
  if (!user) return <section className="card roster ar-page"><h2>考勤排班设置</h2><button type="button" className="secondary" onClick={login}>登录使用</button></section>
  return <RosterWorkspace key={JSON.stringify([space.owner,space.generation,props.month])} {...props}/>
}
function RosterWorkspace({inspect,closeInspector,source,workspace,month,disabled,onApply,onDraft,onIssuesChange}:Props) {
  const {space}=useAccount()
  const [saved,setSaved]=useState<Record<string,Saved>>({})
  const [plansOpen,setPlansOpen]=useState(false)
  const [edit,setEdit]=useState<Edit>(),[located,setLocated]=useState<Target>()
  const [issuesOpen,setIssuesOpen]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
  const [transferDraft,setTransferDraft]=useState<{original?:ShiftTransfer;copyFrom?:ShiftTransfer;initialDates:string[]}>()
  const [transferActive,setTransferActive]=useState(false),[transferReady,setTransferReady]=useState(false)
  const transfer=transferActive?transferDraft:undefined
  const transferSubmit=useRef<(() => Roster)|null>(null)
  const [selectedDates,setSelectedDates]=useState<string[]>([]),[datesOpen,setDatesOpen]=useState(false),datePanelId=useId()
  const [scopes,setScopes]=useState<Scope[]>([]),[scopeOpen,setScopeOpen]=useState(false),scopePanelId=useId()
  const showPicker=!!edit && !located
  const scopeProps={scopes,employees:source.employees,change:setScopes,panelId:scopePanelId,open:scopeOpen,toggle:(open:boolean)=>{
    setScopeOpen(open);if(open)setDatesOpen(false)
  }}
  const [hoursRow,setHoursRow]=useState<{slot:RuleSlot;index:number;plan:Roster}>()
  const lock=useRef(false), live=useRef(true),openedAt=useRef('')
  const days=useMemo(()=>monthDates(month),[month])
  const full=workspace.roster?.plan
  const current=useMemo<Roster>(()=>full?{...full,
    adjustments:full.adjustments.filter(a=>a.period==='week'||a.when.startsWith(month+'-')),
    transfers:full.transfers?.filter(t=>t.from.startsWith(month+'-'))
  }:{groups:[{...all,rules:workspace.rules}],adjustments:[]},[full,month,workspace.rules])
  const version=useMemo(()=>JSON.stringify([current,workspace.rules]),[current,workspace.rules])
  const baseName=workspace.roster?.name || '当前排班'
  const issues=useMemo(()=>source.employees.flatMap(employee=>days.flatMap(date=>{
    const schedule=resolveSchedule({...workspace,roster:{name:baseName,plan:current}},employee,date)
    return schedule.issue?[{employee,date,schedule}]:[]
  })),[source.employees,days,workspace,baseName,current])
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  useEffect(()=>{onIssuesChange?.(!!issues.length);return ()=>onIssuesChange?.(false)},[issues.length,onIssuesChange])
  async function checkIdentity() {
    if(!live.current || !sameSpace(space,await currentSpace()) || !live.current)throw Error('工作区已切换，请重新打开排班设置。')
  }
  async function run<T,>(work:()=>Promise<T>):Promise<T> {
    if(lock.current||disabled)throw Error('当前操作尚未完成，请稍后重试。')
    lock.current=true;setBusy(true);setError('')
    try {await checkIdentity();return await work()}
    finally {lock.current=false;if(live.current)setBusy(false)}
  }
  function perform(work:()=>Promise<void>) {
    void run(work).catch(c=>{if(live.current)setError(c instanceof Error?c.message:'操作失败。')})
  }
  async function commitPlan(next:Roster,name=baseName) {
    if(openedAt.current!==version)throw Error('排班已变更，请重新打开后核对。')
    const restored:Roster={...next,adjustments:[...next.adjustments,...(full?.adjustments.filter(a=>a.period==='date'&&!a.when.startsWith(month+'-'))??[])]}
    if(next.transfers || full?.transfers)restored.transfers=[...(next.transfers??[]),...(full?.transfers?.filter(t=>!t.from.startsWith(month+'-'))??[])]
    validateRoster(restored)
    await checkIdentity()
    const updated={...workspace,roster:{name,plan:restored}}
    const hasConflicts = inspect && source.employees.some(person => days.some(day => resolveSchedule(updated, person, day).issue))
    if (hasConflicts && onDraft) await onDraft(updated)
    else if(inspect)await onApply(updated)
    else if(onDraft)await onDraft(updated)
    else throw Error('排班草稿暂时无法保存。')
  }
  async function openPlans(){
    const values=await reuseTemplates<Saved>(space,'attendance')
    if(!live.current)return
    openedAt.current=version;setSaved(values);setPlansOpen(true)
  }
  async function writeTemplate(name:string,overwrite:boolean,remove=false) {
    await run(async()=>{
      if((overwrite||remove)&&!Object.hasOwn(saved,name))throw Error('方案已移除，请重新打开。')
      const values=await reuseTemplates<Saved>(space,'attendance',{name,
        ...(remove?{}:{value:templateRoster(current)}),...(overwrite||remove?{expected:saved[name]}:{})
      })
      if(live.current)setSaved(values)
    })
  }
  async function applyTemplate(name:string) {
    await run(async()=>{
      const actual=await reuseTemplates<Saved>(space,'attendance')
      if(!Object.hasOwn(actual,name)||JSON.stringify(actual[name])!==JSON.stringify(saved[name])){
        if(live.current)setSaved(actual)
        throw Error('方案已在其他页面变更，请核对后重新套用。')
      }
      const base=templateRoster(actual[name])
      await commitPlan({...base,adjustments:[...base.adjustments,...current.adjustments.filter(a=>a.period==='date')],transfers:current.transfers},name)
      if(live.current)setMessage('已套用「'+name+'」，本月安排已保留。')
    })
  }
  function resetTransfer(){setTransferActive(false);setTransferDraft(undefined);setTransferReady(false);transferSubmit.current=null}
  function closeEditor(){resetTransfer();setEdit(undefined);setHoursRow(undefined);setLocated(undefined);setScopeOpen(false);setDatesOpen(false);setError('')}
  function startEdit(scope:Scope=all,period:Edit['period']='regular',when='') {
    closeEditor();openedAt.current=version;setScopes([scope]);setSelectedDates(period==='date'&&when?[when]:[])
    setEdit({...scope,period,when:period==='week'?(when||'1'):when,start:period==='regular'?workspace.rules.points[0].scheduled:'',end:period==='regular'?workspace.rules.points[3].scheduled:'',rest:false})
  }
  function openRow(period:Edit['period'],index:number,replace?:number[],copy=false){
    resetTransfer();setScopeOpen(false);setDatesOpen(false);setError('')
    const row=period==='regular'?current.groups[index]:current.adjustments[index]
    if(!row)return
    const scope={by:row.by,value:row.value}
    setScopes([scope]);setSelectedDates('when' in row && row.period==='date'?[row.when]:[])
    if('rules' in row)setEdit({...scope,period,index,copy,replace,when:'',start:row.rules.points[0].scheduled,end:row.rules.points[3].scheduled,rest:false})
    else setEdit({...row,index,copy,replace,start:row.start??'',end:row.end??'',rest:!!row.rest,segments:row.segments?.map(s=>({...s}))})
  }
  function openTransfer(original:ShiftTransfer,copy=false){
    startEdit(all,'date',original.from)
    setScopes(original.members.map(m=>({by:'employee',value:m.id})))
    setTransferDraft({...(copy?{copyFrom:original}:{original}),initialDates:[original.from]});setTransferActive(true)
  }
  function openRef(row:RosterRuleRef,copy=false){
    closeEditor();openedAt.current=version
    if(row.period==='transfer'){const t=current.transfers?.[row.index];if(t)openTransfer(t,copy)}
    else openRow(row.period,row.index,undefined,copy)
  }
  function locate(t:Target){
    setIssuesOpen(false)
    const affected=current.transfers?.find(r=>(r.from===t.date||r.to===t.date)&&r.members.some(m=>m.id===t.employee.id))
    if(affected&&t.schedule.issue?.includes('调班')){openTransfer(affected);return}
    const ids=t.schedule.indices??[]
    if(!ids.length)startEdit({by:'employee',value:t.employee.id},'regular')
    else {openedAt.current=version;openRow(t.schedule.groupIssue?'regular':current.adjustments[ids[0]].period,ids[0],ids)}
    setLocated(t)
  }
  function buildEdit(){
    if(!edit)throw Error('请选择一条规则。')
    const {period,index,when,start,end,rest,replace,segments}=edit
    const targets=located?[{by:edit.by,value:edit.value}]:scopes
    if(!targets.length)throw Error('请选择适用范围。')
    const dates=period==='date'&&!located?selectedDates:[when]
    if(period==='date'&&(!dates.length||dates.some(d=>!days.includes(d))))throw Error('请选择本月日期。')
    const removed=edit.copy?[]:replace??(index===undefined?[]:[index])
    const next={...current}
    const matches=(row:Scope)=>targets.some(scope=>sameScope(scope,row))
    let conflicts:Scope[]
    let slot:RuleSlot
    let resultIndex:number
    if(period==='regular'){
      const baseGroup=index===undefined?undefined:current.groups[index]
      const restGroups=current.groups.filter((_,i)=>!removed.includes(i))
      conflicts=restGroups.filter(matches)
      const keep=restGroups.filter(row=>!matches(row))
      const entries=targets.map(scope=>{
        const group=baseGroup??current.groups.find(g=>sameScope(g,scope))
        const base=group?.rules??workspace.rules
        const points=base.points.map((p,i)=>{
          let scheduled=p.scheduled
          if(i===0&&start)scheduled=start
          else if(i===3&&end)scheduled=end
          else if(base.mode==='four'&&edit.noon&&(i===1||i===2))scheduled=edit.noon[i-1]
          return {...p,scheduled}
        }) as Rules['points']
        const rules={...base,points,restWeekdays:edit.restWeekdays??base.restWeekdays,
          ...(base.mode==='two'&&edit.lunch?{lunch:edit.lunch}:{}),workDates:[],restDates:[]}
        return {...group,...scope,rules}
      })
      next.groups=[...keep,...entries];slot={...targets[0],period,when:''};resultIndex=keep.length
    }else{
      if(!rest&&!start&&!end&&period==='week')throw Error('请填写要调整的时间。')
      const restRows=current.adjustments.filter((_,i)=>!removed.includes(i))
      const collides=(a:Adjustment)=>matches(a)&&a.period===period&&dates.includes(a.when)
      conflicts=restRows.filter(collides)
      const keep=restRows.filter(a=>!collides(a))
      if(!rest&&period==='date'&&segments?.length)validateRosterSegments(segments)
      const changes=rest?{rest:true}:period==='date'&&segments?.length?{segments}:{...(start?{start}:{}),...(end?{end}:{})}
      const entries=dates.flatMap(date=>targets.map(scope=>({...scope,period,when:date,...changes})))
      next.adjustments=[...keep,...entries];slot={...targets[0],period,when:dates[0]};resultIndex=keep.length
    }
    validateRoster(next)
    return {next,slot,index:resultIndex,conflicts}
  }
  async function applyEdit(){
    const {next,conflicts}=buildEdit()
    if(conflicts.length){
      if(edit?.copy)throw Error('副本与已有安排的适用范围和生效时间相同，请调整后再复制。')
      if(!await confirmAttendanceAction(conflicts.map(scopeText).join('、')+' 已有安排。采用新安排？','替换已有安排','替换安排'))return
    }
    await saveEdit(next)
  }
  async function saveEdit(next:Roster){
    await commitPlan(next)
    if(live.current){closeEditor();setMessage('已更新本次排班。')}
  }
  function previewHours(){
    try{const {next,slot,index}=buildEdit();setError('');setHoursRow({slot,index,plan:next})}
    catch(c){setError(c instanceof Error?c.message:'无法预览工时。')}
  }
  async function deleteRow(row:RosterRuleRef){
    const {period,index}=row
    const t=period==='transfer'?current.transfers?.[index]:undefined
    const text=t?'删除后，'+t.from+' 与 '+t.to+' 两天的排班一起恢复。':'确认从当前排班删除这条规则？'
    if(!await confirmAttendanceAction(text,t?'删除临时调班':'删除规则','确认删除'))return
    const next={...current}
    if(t){
      next.transfers=current.transfers?.filter(item=>item.id!==t.id)
      const ids=new Set(t.members.map(m=>m.id))
      for(const employee of source.employees.filter(e=>ids.has(e.id)))for(const date of [t.from,t.to]){
        if(next.transfers?.some(other=>(other.from===date||other.to===date)&&other.members.some(m=>m.id===employee.id))){
          const check=resolveSchedule({...workspace,roster:{name:baseName,plan:next}},employee,date)
          if(check.issue)throw Error(employee.name+' · '+date+' · '+check.issue)
        }
      }
    }else if(period==='regular')next.groups=current.groups.filter((_,i)=>i!==index)
    else next.adjustments=current.adjustments.filter((_,i)=>i!==index)
    await commitPlan(next)
    if(live.current)setMessage('已删除规则。')
  }
  const patch=(v:Partial<Edit>)=>setEdit(old=>old&&({...old,...v}))
  function changeArrangement(arrangement:Edit['period']|'transfer'){
    if(!edit)return
    setError('');setDatesOpen(false)
    if(arrangement==='transfer'){setTransferDraft(old=>old??{initialDates:edit.period==='date'?selectedDates:[]});setTransferActive(true);return}
    setTransferActive(false)
    if(edit.period!==arrangement)patch({period:arrangement,when:arrangement==='date'?selectedDates[0]||'':'1',rest:false})
  }
  const [detailsOpen,setDetailsOpen]=useState(false),[dept,setDept]=useState<string|null>(null)
  const [date,setDate]=useState(month+'-01'),[detail,setDetail]=useState<Employee>()
  const departments=[...new Set(source.employees.map(e=>e.department))]
  function inspectDay(employee:Employee,d:string):Target {
    return {employee,date:d,schedule:resolveSchedule({...workspace,roster:{name:baseName,plan:current}},employee,d)}
  }
  function dayText(s:Schedule){
    if(s.issue)return '待修正'
    if(s.rest)return s.scheduledRest?'全天排休':'休息日'
    if(s.segments?.length)return s.segments.map(part=>part.start+'–'+part.end+(part.kind==='work'?' 上班':' 排休')).join('、')
    if(s.rules.transferParts?.length)return s.rules.transferParts.map(part=>part.span.map(value=>showTime(value).replace(/:00$/,'')).join('–')).join('、')
    return s.rules.points[0].scheduled+'–'+s.rules.points[3].scheduled
  }
  function editDay(target:Target){
    setDetail(undefined)
    if(target.schedule.issue){locate(target);return}
    const index=current.adjustments.findIndex(a=>a.by==='employee'&&a.value===target.employee.id&&a.period==='date'&&a.when===target.date)
    if(index!==-1)openRef({period:'date',index})
    else startEdit({by:'employee',value:target.employee.id},'date',target.date)
  }
  function segmentLimit(end:string){return end?showTime(Math.min(86399,seconds(end)+900)).replace(/:00$/,''):''}
  function addSegment(){
    if(!edit)return
    const last=edit.segments?.at(-1)
    if(last){patch({segments:[...edit.segments!,{kind:last.kind==='work'?'rest':'work',start:last.end,end:'',...(last.kind==='rest'?{until:''}:{})}]});return}
    const first=edit.start||workspace.rules.points[0].scheduled, lastEnd=workspace.rules.points[3].scheduled
    const split=edit.end||lastEnd
    const entries:RosterSegment[]=[{kind:'work',start:first,end:split,until:segmentLimit(split)}]
    if(seconds(split)<seconds(lastEnd))entries.push({kind:'rest',start:split,end:lastEnd})
    patch({segments:entries})
  }
  function updateSegment(index:number,changes:Partial<RosterSegment>){
    if(!edit?.segments)return
    patch({segments:edit.segments.map((s,i)=>{
      if(i!==index)return s
      const changed={...s,...changes}
      if(changed.kind==='rest')delete changed.until
      else if(changes.kind==='work'||(changes.end!==undefined&&(!s.until||s.until===segmentLimit(s.end))))changed.until=segmentLimit(changed.end)
      return changed
    })})
  }
  const originalRegular=edit?.period==='regular'&&edit.index!==undefined?current.groups[edit.index]?.rules:undefined
  const regular=originalRegular??(scopes.length===1?current.groups.find(g=>sameScope(g,scopes[0]))?.rules:undefined)??workspace.rules
  const regularRest=edit?.restWeekdays??regular.restWeekdays
  const regularLunch=edit?.lunch??regular.lunch??{enabled:false,start:regular.points[1].scheduled,end:regular.points[2].scheduled}
  const regularNoon=edit?.noon??[regular.points[1].scheduled,regular.points[2].scheduled]
  const tables=<>
    <div className="roster-settings-head">{!inspect&&<h2>考勤排班设置</h2>}<div className="actions">
      <button type="button" className="secondary" disabled={disabled||busy} onClick={()=>perform(openPlans)}>排班方案</button>
      <button type="button" disabled={disabled||busy} onClick={()=>startEdit()}>新增规则</button>
    </div></div>
    <RosterRuleList plan={current} employees={source.employees} workspace={workspace} disabled={disabled||busy}
      onCopy={r=>openRef(r,true)} onEdit={r=>openRef(r)} onDelete={r=>{openedAt.current=version;perform(()=>deleteRow(r))}}/>
    {!!issues.length && <div className="roster-warn" role="alert"><div><b>{issues.length} 条排班异常</b> {issues[0].employee.name} · {issues[0].date} · {issues[0].schedule.issue}</div>
      <button type="button" disabled={disabled||busy} className="secondary" onClick={()=>issues.length===1?locate(issues[0]):setIssuesOpen(true)}>{issues.length===1?'定位并修改':'查看异常'}</button></div>}
    <details className="roster-employee-detail" onToggle={e=>setDetailsOpen(e.currentTarget.open)}><summary>员工排班明细</summary>
      {detailsOpen && <><div className="roster-tools"><label>查看日期 <input type="date" min={days[0]} max={days.at(-1)} value={date} onChange={e=>{if(days.includes(e.target.value))setDate(e.target.value)}}/></label>
        <label>部门 <select value={dept===null?'all':'d'+dept} onChange={e=>setDept(e.target.value==='all'?null:e.target.value.slice(1))}><option value="all">全部部门</option>{departments.map(d=><option key={d} value={'d'+d}>{d||'未提供部门'}</option>)}</select></label></div>
        <div className="roster-scroll"><table><thead><tr>{['员工 / 工号','部门','班次','生效规则','操作'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{source.employees.filter(e=>dept===null||e.department===dept).map(e=>{
          const t=inspectDay(e,date)
          return <tr key={e.id}><td>{e.name} · {e.id}</td><td>{e.department||'—'}</td><td>{dayText(t.schedule)}</td><td>{t.schedule.issue||t.schedule.reason}</td>
            <td><button type="button" className="text" onClick={()=>t.schedule.issue?locate(t):setDetail(e)}>{t.schedule.issue?'定位并修改':'查看'}</button></td></tr>
        })}</tbody></table></div></>}
    </details>
    {!edit && !plansOpen && error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </>
  return <div className="ar-page">
    {inspect?<Sheet title="考勤排班设置" className="roster-settings-dialog" busy={busy} close={()=>closeInspector?.()}>{tables}</Sheet>:<section className="card roster roster-settings">{tables}</section>}
    {detail && <Sheet title={detail.name+' · '+detail.id} close={()=>setDetail(undefined)}><div className="roster-scroll"><table><thead><tr><th>日期</th><th>班次</th><th>生效规则</th><th>操作</th></tr></thead>
      <tbody>{days.map(d=>{const t=inspectDay(detail,d);return <tr key={d}><td>{d}</td><td>{dayText(t.schedule)}</td><td>{t.schedule.issue||t.schedule.reason}</td><td><button type="button" onClick={()=>editDay(t)}>调整</button></td></tr>})}</tbody></table></div></Sheet>}
    {plansOpen && <RosterPlansDialog current={current} saved={saved} employees={source.employees} activeName={workspace.roster?.name} close={()=>setPlansOpen(false)}
      onApply={applyTemplate} onSave={(n,o)=>writeTemplate(n,o)} onDelete={n=>writeTemplate(n,false,true)}/>}
    {issuesOpen && <Sheet title="本月排班异常" close={()=>setIssuesOpen(false)}><ul className="roster-rules">{issues.map(t=><li key={JSON.stringify([t.employee.id,t.date])}>
      <span>{t.employee.department} · {t.employee.name} · {t.date}<br/>{t.schedule.issue}</span><button type="button" className="secondary" onClick={()=>locate(t)}>定位并修改</button></li>)}</ul></Sheet>}
    {edit && !hoursRow && <Sheet className={transfer?'roster-editor-dialog st-transfer-editor':'roster-editor-dialog'}
      title={located?'定位并修改':edit.copy||transfer?.copyFrom?'复制规则':transfer?.original||edit.index!==undefined?'编辑规则':'新增规则'} busy={busy} close={closeEditor}>
      <p className="editor-name">{transfer||edit.period==='date'?'仅本月使用':'可保存到方案'}</p>
      <form className="editor-fields" onSubmit={e=>{e.preventDefault()
        if(transfer){const submit=transferSubmit.current;if(submit&&transferReady)perform(()=>saveEdit(submit()))}
        else perform(applyEdit)
      }}>
        {located && <p className="roster-warn">{located.employee.department} · {located.employee.name} · {located.employee.id} · {located.date} {located.schedule.issue}</p>}

        {edit.replace && edit.replace.length > 1 && <label>采用的安排
          <select data-roster-focus aria-label="采用的安排" value={edit.index} onChange={e => openRow(edit.period, Number(e.target.value), edit.replace)}>{edit.replace.map(i => {
            const a = edit.period === 'regular' ? current.groups[i].rules : current.adjustments[i]
            return <option key={i} value={i}>{'points' in a ? a.points[0].scheduled + '–' + a.points[3].scheduled : a.rest ? '全天排休' : (a.start || '沿用') + '–' + (a.end || '沿用')}</option>
          })}</select>
        </label>}

        <div className="edit-grid">
        {showPicker ? <RuleScopePicker {...scopeProps} /> : <label>适用范围<input readOnly value={scopeText(edit)} /></label>}

        <label>安排方式
          <select disabled={edit.index !== undefined || !!located || !!transfer?.original || !!transfer?.copyFrom} value={transfer ? 'transfer' : edit.period}
            onChange={e => changeArrangement(e.target.value as Edit['period'] | 'transfer')}>
            <option value="regular">常规工作日</option>
            <option value="week">每周重复</option>
            <option value="date">仅指定日期</option>
            {showPicker && <option value="transfer">临时调班</option>}
          </select>
        </label>

        {showPicker && scopeOpen && <RuleScopePicker {...scopeProps} panel />}
        {!transfer && <>
        {edit.period === 'week' && <label>重复日期
          <select disabled={!!located} value={edit.when} onChange={e => patch({ when: e.target.value })}>{weekdays.map((v, i) => <option value={i} key={v}>{v}</option>)}</select>
        </label>}
        {edit.period === 'date' && (showPicker ? <div className="jx-scope-field">
          <label htmlFor={datePanelId+'-trigger'}>指定日期</label>
          <button id={datePanelId+'-trigger'} className="jx-scope-trigger" type="button" aria-expanded={datesOpen} aria-controls={datePanelId}
            onClick={() => {setDatesOpen(!datesOpen);setScopeOpen(false)}}>
            <span>{selectedDates.map(d => d.slice(5)).join('、') || '选择日期'}</span><i aria-hidden="true"/>
          </button>
        </div> : <label>指定日期
          <input disabled={!!located} type="date" required min={days[0]} max={days.at(-1)} value={edit.when} onChange={e => patch({ when: e.target.value })} />
        </label>)}

        {edit.period !== 'regular' && <label className="jx-day-arrangement">当天安排
          <select value={edit.rest ? 'rest' : 'work'} onChange={e => patch({ rest: e.target.value === 'rest' })}>
            <option value="work">调整班次</option>
            <option value="rest">排休</option>
          </select>
        </label>}

        {edit.period === 'date' && showPicker && datesOpen && <div className="jx-scope-panel" id={datePanelId} aria-label="选择本月日期">
          <div className="rule-calendar-grid">
            {['周一','周二','周三','周四','周五','周六','周日'].map(w => <small key={w}>{w}</small>)}
            {Array.from({length: (new Date(days[0]+'T00:00:00Z').getUTCDay()+6)%7},(_,i) => <span key={i}/>)}
            {days.map(d => <button type="button" key={d} className={selectedDates.includes(d) ? 'selected' : 'secondary'}
              aria-label={d} aria-pressed={selectedDates.includes(d)}
              onClick={() => setSelectedDates(prev => prev.includes(d) ? prev.filter(value => value!==d) : [...prev,d].sort())}>{d.slice(-2)}</button>)}
          </div>
          <div className="jx-scope-panel-footer"><button type="button" className="text" onClick={() => {
            setDatesOpen(false);document.getElementById(datePanelId+'-trigger')?.focus()
          }}>完成选择</button></div>
        </div>}
        </>}
        </div>
        {transferDraft && <fieldset hidden={!transfer} disabled={!transfer || busy} style={{display: transfer ? 'contents' : 'none'}}>
          <ShiftTransferFields workspace={workspace} plan={current} days={days} employees={source.employees}
            scopes={scopes} initialDates={transferDraft.initialDates} original={transferDraft.original} copyFrom={transferDraft.copyFrom} submitRef={transferSubmit} onReady={setTransferReady}/>
        </fieldset>}
        {!transfer&&edit.period==='regular'&&<>
          <fieldset className="roster-weekdays"><legend>工作日</legend>
            {[1,2,3,4,5,6,0].map(d=><label key={d}><input type="checkbox" checked={!regularRest.includes(d)}
              onChange={e=>patch({restWeekdays:e.target.checked?regularRest.filter(day=>day!==d):[...regularRest,d]})}/>{weekdays[d]}</label>)}
          </fieldset>
          {regular.mode==='two'&&<label className="roster-lunch-toggle"><input type="checkbox" checked={regularLunch.enabled} onChange={e=>patch({lunch:{...regularLunch,enabled:e.target.checked}})}/>扣除午休</label>}
          {(regular.mode==='four'||regularLunch.enabled)&&<div className="shift-times">
            <label>午休开始<input type="time" step="1" required value={regular.mode==='four'?regularNoon[0]:regularLunch.start}
              onChange={e=>patch(regular.mode==='four'?{noon:[e.target.value,regularNoon[1]]}:{lunch:{...regularLunch,start:e.target.value}})}/></label>
            <label>午休结束<input type="time" step="1" required value={regular.mode==='four'?regularNoon[1]:regularLunch.end}
              onChange={e=>patch(regular.mode==='four'?{noon:[regularNoon[0],e.target.value]}:{lunch:{...regularLunch,end:e.target.value}})}/></label>
          </div>}
        </>}
        {!transfer && !edit.rest && <>
          {edit.period==='date'&&edit.segments?.length?<div className="roster-segments">{edit.segments.map((s,i)=><fieldset key={i} className="roster-segment"><legend>时段 {i+1}</legend>
            <label>时段类型<select value={s.kind} onChange={e=>updateSegment(i,{kind:e.target.value as RosterSegment['kind']})}><option value="work">上班</option><option value="rest">排休</option></select></label>
            <label>开始时间<input type="time" step="1" required value={s.start} onChange={e=>updateSegment(i,{start:e.target.value})}/></label>
            <label>结束时间<input type="time" step="1" required value={s.end} onChange={e=>updateSegment(i,{end:e.target.value})}/></label>
            {s.kind==='work'&&<label>下班取卡终点<input type="time" step="1" required value={s.until??''} onChange={e=>updateSegment(i,{until:e.target.value})}/></label>}
            <button type="button" className="text" onClick={()=>patch({segments:edit.segments?.filter((_,j)=>j!==i)})}>移除时段</button>
          </fieldset>)}</div>:<div className="shift-times">
            <label>上班时间<input data-roster-focus={located&&!edit.replace?.length?true:undefined} type="time" step="1" value={edit.start} onChange={e=>patch({start:e.target.value})}/></label>
            <label>下班时间<input type="time" step="1" value={edit.end} onChange={e=>patch({end:e.target.value})}/></label></div>}
          {edit.period==='date'&&<button type="button" className="text" onClick={addSegment}>＋ 添加时段</button>}
        </>}
        <div className="actions">
          {!transfer&&<button type="button" className="secondary" disabled={busy} onClick={previewHours}>工时预览</button>}
          <button type="button" className="secondary" disabled={busy} onClick={closeEditor}>取消</button>
          <button type="submit" disabled={disabled||busy||!!transfer&&!transferReady}>{edit.copy||transfer?.copyFrom?'确认复制':'保存规则'}</button>
        </div>
        {error&&<p role="alert">{error}</p>}
      </form>
    </Sheet>}
    {hoursRow && <RuleHoursPreview {...hoursRow} workspace={workspace} employees={source.employees} dates={days} close={()=>setHoursRow(undefined)}
      pieces={schedule=>schedule.segments?rosterSpans(schedule.segments,schedule.rules):workSegments(schedule.rules).map(span=>({kind:'work',span}))}/>}
  </div>
}
