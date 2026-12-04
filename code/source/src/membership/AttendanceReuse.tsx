import { DateHours } from './DateHours'
import { RosterPreview, scheduleTime } from './RosterPreview'
import { RosterDatePanel } from './RosterDatePanel'
import { DateCollision, type Collision } from './DateCollision'
import { adjustmentDescription, adjustmentSummary, matchesEmployee, ruleListRows, scopeNames, type RuleRow } from './roster-list'
import { DateSegments, defaultDepartureLimit } from './DateSegments'
import { type RosterSegment } from '../domain/attendance-workbench/roster-segments'
import { ShiftTransferFields, TransferRows } from './ShiftTransferDialog'
import type { ShiftTransfer } from '../domain/attendance-workbench/shift-transfer'
import { confirmAttendanceAction } from '../attendance/attendanceWindows'
import { RuleScopePicker, sameScope } from './RuleScopePicker'
import { RuleHoursPreview, type RuleSlot } from './RuleHoursPreview'
import { RosterDialog as Sheet } from './RosterDialog'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {saveGuestTemplate} from './guest-save'
import { useAccount } from '../account/context'
import { reuseTemplates } from '../domain/local-project'
import type { AttendanceSource, AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'
import { monthDates } from '../domain/attendance-workbench/time'
import { priorityText, resolveSchedule, templateRoster, weekdays } from '../domain/attendance-workbench/roster'
import type { Roster, Schedule, Scope, ShiftGroup } from '../domain/attendance-workbench/roster'
import './roster-overlay.css'
import './attendance-reuse.css'
import { ScheduleSettings, scheduleRows } from './ScheduleSettings'
import type { DraftEditor } from './single-arrangements'

type Saved = Roster | ShiftGroup[]
type Target = { employee: Employee; date: string; schedule: Schedule }
type Edit = Scope & { enabled?:boolean; label?:string; listRow?:RuleRow; period: 'regular' | 'week' | 'date'; when: string; start: string; end: string; rest: boolean; segments?: RosterSegment[]; index?: number; replace?: number[]; copyIndex?: number }
type Props = { fileName?:string; draftEditor?:DraftEditor; onSaveCurrent?: (w:AttendanceWorkspace)=>void; inspect?: boolean; closeInspector?: () => void; source: AttendanceSource; workspace: AttendanceWorkspace; month: string; disabled: boolean; onApply: (w: AttendanceWorkspace) => Promise<void>; onPreview: (v: boolean) => void }
const all: Scope = { by: 'all', value: '' }
/** 现有项目草稿、可复用模板与单日排班分别保存，预览通过后进入原人工核对流程。 */
export function AttendanceReuse({ fileName='', draftEditor, onSaveCurrent, inspect, closeInspector, source, workspace, month, disabled, onApply, onPreview }: Props) {
  const { user, space, login,loginToContinue } = useAccount()
  const [saved, setSaved] = useState<Record<string, Saved>>({}), [name, setName] = useState(workspace.roster?.name ?? ''), [,select] = useState('')
  const [plan, setPlan] = useState<Roster | null>(() => workspace.roster ? { ...workspace.roster.plan, adjustments: workspace.roster.plan.adjustments.filter(a => a.period === 'week' || a.when.startsWith(month + '-')) } : null)
  const [preview, setPreview] = useState(false), [dept, setDept] = useState<string | null>(null)
  const [hoursDate,setHoursDate]=useState('')
  const [previous,setPrevious] = useState<Roster>()
  const [detail, setDetail] = useState<Employee>(), [edit, setEdit] = useState<Edit|undefined>(()=>draftEditor?{...draftEditor.slot,period:'date',start:draftEditor.slot.start??'',end:draftEditor.slot.end??'',rest:!!draftEditor.slot.rest}:undefined), [located, setLocated] = useState<Target>()
  const [issuesOpen, setIssuesOpen] = useState(false), [manage, setManage] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [transferDraft, setTransferDraft] = useState<{ original?: ShiftTransfer; copyFrom?: ShiftTransfer; initialDates: string[] }|undefined>(()=>draftEditor?.original?{...(draftEditor.copy?{copyFrom:draftEditor.original}:{original:draftEditor.original}),initialDates:[]}:undefined)
  const [transferActive, setTransferActive] = useState(!!draftEditor?.original)
  const transfer = transferActive ? transferDraft : undefined
  const transferSubmit = useRef<(() => Roster) | null>(null)
  const [transferReady, setTransferReady] = useState(false)
  const [selectedDates, setSelectedDates] = useState<string[]>(draftEditor?.dates.filter(Boolean)??[])
  const [saveMode, setSaveMode] = useState<'once' | 'update' | 'copy'>('once')
  const [choice,setChoice] = useState('')
  const [collision,setCollision] = useState<Collision>()
  const [ruleName, setRuleName] = useState('')
  const [datesOpen, setDatesOpen] = useState(false)
  const datePanelId = useId()
  const [scopes,setScopes] = useState<Scope[]>(draftEditor?.scopes??[])
  const [scopeOpen, setScopeOpen] = useState(false)
  const scopePanelId = useId()
  const showPicker = !!edit && (edit.index === undefined || !!edit.listRow) && !located
  const scopeProps = { scopes, employees: source.employees, change: setScopes, panelId: scopePanelId, open: scopeOpen, toggle: (open: boolean) => {
    setScopeOpen(open)
    if (open) setDatesOpen(false)
  } }
  const [hoursRow,setHoursRow] = useState<{slot:RuleSlot;index:number;row?:RuleRow}>()
  const lock = useRef(false)
  const current = useMemo(() => (preview ? plan : workspace.roster?.plan) ?? { groups: [{ ...all, rules: workspace.rules }], adjustments: [] }, [plan, preview, workspace.roster, workspace.rules])
  const days = useMemo(() => monthDates(month), [month])
  const rows = useMemo(() => !preview || !user ? [] : source.employees.flatMap(employee => days.map(date => ({ employee, date, schedule: resolveSchedule({ ...workspace, roster: { name, plan: current } }, employee, date) }))), [source, days, workspace, current, name, preview, user])
  const issues = rows.filter(r => r.schedule.issue)
  useEffect(() => {
    let live = true
    if (user && !draftEditor) reuseTemplates<Saved>(space, 'attendance').then(v => {
      if (live) setSaved(v)
    }).catch(() => {
      if (live) setError('读取本机规则失败。')
    })
    return () => {
      live = false
    }
  }, [user, space, draftEditor])
  /** 避免重复保存或连续点击计算。 */
  async function perform(fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败。')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function showPreview(v: boolean) {
    setPreview(v)
    onPreview(v)
  }
  function resetTransfer() {
    setSaveMode('once')
    setRuleName('')
    setTransferActive(false)
    setTransferDraft(undefined)
    setTransferReady(false)
    transferSubmit.current = null
  }
  function closeEditor() {
    setCollision(undefined)
    if(draftEditor){draftEditor.close();return}
    resetTransfer()
    setChoice('')
    setEdit(undefined)
    setScopeOpen(false)
    setDatesOpen(false)
    setError('')
  }
  /** 新建规则时共享人员和日期；在同一弹窗切换安排方式可继续之前的草稿。 */
  function startEdit(scope: Scope = all, period: Edit['period'] = 'week', when = '1') {
    setError('')
    resetTransfer()
    setDatesOpen(false)
    setSelectedDates(period === 'date' && when ? [when] : [])
    setScopeOpen(false)
    setScopes(scope.by === 'all' ? [] : [scope])
    setEdit({ ...scope, period, when, start: '', end: '', rest: false })
    setLocated(undefined)
  }
  function openRow(period: Edit['period'], index: number, replace?: number[], listRow?:RuleRow) {
    resetTransfer()
    setScopeOpen(false)
    setDatesOpen(false)
    setSelectedDates(listRow?.slot.period === 'date' ? [listRow.slot.when] : [])
    if (listRow) setScopes(listRow.scopes)

    if (period === 'regular') {
      const g = current.groups[index]
      setEdit({ ...g, period, index, listRow, label:g.label || '常规班', when: '', start: g.rules.points[0].scheduled, end: g.rules.points[3].scheduled, rest: false, replace })
    } else {
      const a = current.adjustments[index]
      setEdit({ ...a, index, listRow, start: a.start ?? '', end: a.end ?? '', rest: !!a.rest, replace })
    }
    setError('')
  }
  /** 已保存调班和新增调班使用相同的编辑器，恢复当时选中的员工。 */
  function openTransfer(original: ShiftTransfer, copy = false) {
    startEdit(all, 'date', original.from)
    setScopes(original.members.map(member => ({ by: 'employee', value: member.id })))
    setTransferDraft({ ...(copy ? {copyFrom: original} : {original}), initialDates: [original.from] })
    setTransferActive(true)
  }
  /** 沿用既有编辑表单，只在用户保存后新增规则。 */
  function copyRule(period: Edit['period'], index: number, listRow: RuleRow) {
    const row = period === 'regular' ? current.groups[index] : current.adjustments[index]
    startEdit(row, period, 'when' in row ? row.when : '')
    setScopes(listRow.scopes)
    setEdit({...row, period, when:'when' in row ? row.when : '', copyIndex:index, listRow, label:'label' in row ? row.label || '常规班' : '常规班',
      start:'rules' in row ? row.rules.points[0].scheduled : row.start ?? '',
      end:'rules' in row ? row.rules.points[3].scheduled : row.end ?? '',
      rest:'rest' in row && !!row.rest})
  }
  async function deleteRule(period: Edit['period'], indices: number[]) {
    if (!await confirmAttendanceAction('确认删除这条规则？', '删除规则', '确认删除')) return
    const next = period === 'regular' ? {...current, groups:current.groups.filter((_, i) => !indices.includes(i))}
      : {...current, adjustments:current.adjustments.filter((_, i) => !indices.includes(i))}
    await saveTransfer(next)
  }
  function locate(t: Target) {
    setChoice('')
    resetTransfer()
    setSelectedDates([])
    setDatesOpen(false)
    setScopeOpen(false)
    setIssuesOpen(false)
    setManage(false)
    setDetail(undefined)
    setDept(t.employee.department)
    setLocated(t)
    setError('')
    const ids = t.schedule.indices ?? []
    if (!ids.length) {
      setEdit({ by: 'employee', value: t.employee.id, period: 'regular', when: '', start: workspace.rules.points[0].scheduled, end: workspace.rules.points[3].scheduled, rest: false })
      return
    }
    const i = ids[0]
    openRow(t.schedule.groupIssue ? 'regular' : current.adjustments[i].period, i, ids)
  }
  async function applyEdit() {
    if (!edit) return
    if (located && (edit.replace?.length??0)>1 && !choice) throw Error('请选择采用的安排。')
    const { by, value, period, when, start, end, rest, index, replace } = edit
    const next = { ...current }
    const segments = period === 'date' && !rest ? edit.segments : undefined
    const setting = rest ? {rest:true} : segments ? {segments} : {...(start ? {start} : {}), ...(end ? {end} : {})}
    const bulk = showPicker
    const targets = bulk ? scopes : [{by,value}]
    if (!targets.length) throw Error('请选择适用范围。')
    const enabled = edit.enabled !== false
    const copying = edit.copyIndex !== undefined || draftEditor?.copy
    if (!enabled && copying) throw Error('请选择副本的班次或当天安排。')
    if (!enabled && bulk && !edit.listRow && !draftEditor) throw Error('请选择要增加的班次或当天安排。')
    const effectiveDates = period === 'date' && bulk ? selectedDates : [when]
    if (period === 'date' && (!effectiveDates.length || effectiveDates.some(d => !days.includes(d)))) {
      throw Error('请选择本月的一个或多个日期。')
    }
    const matches = (row: Scope) => targets.some(scope => sameScope(scope, row))
    const removed = new Set(copying ? [] : edit.listRow?.indices ?? replace ?? (index === undefined ? [] : [index]))
    const groups = current.groups.filter((_,i) => !removed.has(i))
    const adjustments = current.adjustments.filter((_,i) => !removed.has(i))
    const matchingDates = adjustments.filter(row => matches(row) && row.period === period && effectiveDates.includes(row.when))
    const existing = period === 'regular' ? groups.filter(matches) : matchingDates
    if (copying && existing.length && !draftEditor) throw Error('这个范围和生效时间已有规则，请调整副本后再保存。')
    if (period === 'regular') {
      const label = (edit.label ?? '常规班').trim()
      if (enabled && (!label || !start || !end)) throw Error('请填写班次名称和上下班时间。')
      const changes = enabled ? targets.map(scope => {
        const originalIndex = edit.copyIndex ?? index
        const base = (originalIndex === undefined ? current.groups.find(g=>sameScope(g,scope)) : current.groups[originalIndex])?.rules ?? workspace.rules
        return {...scope,label,rules:{...base,points:base.points.map((p,i)=>({...p,scheduled:i===0?start:i===3?end:p.scheduled})) as typeof base.points}}
      }) : []
      next.groups = [...groups.filter(row=>!matches(row)),...changes]
    } else {
      if (enabled && !rest && !start && !end && period === 'week') throw Error('请填写上班或下班时间。')
      const entries = enabled ? effectiveDates.flatMap(when => targets.map(scope => ({...scope,period,when,...setting}))) : []
      next.adjustments = [...adjustments.filter(a=>!matchingDates.includes(a)),...entries]
      if (segments && enabled) {
        const project = {...workspace,roster:{name,plan:next}}
        for (const employee of source.employees.filter(person=>targets.some(scope=>matchesEmployee(scope,person)))) {
          for (const day of effectiveDates) {
            const issue=resolveSchedule(project,employee,day).issue
            if (issue) throw Error(employee.name+' · '+day+' · '+issue)
          }
        }
      }
      if (draftEditor) { draftEditor.save({...current,adjustments:entries}); return }
      const originalDate=edit.listRow?.slot.when ?? (index === undefined ? undefined : current.adjustments[index]?.when)
      if (period === 'date' && !copying && originalDate && matchingDates.length && entries.length===1 && entries[0].when!==originalDate) {
        templateRoster(next)
        setCollision({next,from:originalDate,existing:matchingDates,incoming:entries[0]})
        return
      }
    }
    if (bulk && existing.length) {
      const labels = existing.map(row => scopeNames(source.employees)(row) + ('period' in row && row.period === 'date' ? ' · '+row.when : ''))
      if (!await confirmAttendanceAction(labels.join('、')+' 已有安排，是否替换？','替换已有安排','替换安排')) return
    }
    await persistEdit(next)
  }
  async function persistEdit(next:Roster) {
    if (!edit) return
    const {period} = edit
    const template = templateRoster(next)
    let activeName = workspace.roster?.name || name || '当前考勤规则'
    if (period !== 'date' && saveMode !== 'once') {
      const updating = saveMode === 'update'
      const key = updating ? activeName : ruleName.trim()
      if (!key || (updating && !Object.hasOwn(saved, key))) throw Error('请填写新规则名称。')
      const list = await reuseTemplates<Saved>(space, 'attendance', {
        name:key, value:template, ...(updating ? {expected:saved[key]} : {})
      })
      activeName = key
      setSaved(list)
      setName(key)
      select(key)
    }
    const project = {...workspace, roster:{name:activeName, plan:next}}
    if (inspect) await onApply(project)
    else if (!preview) onSaveCurrent?.(project)
    setPlan(next)
    closeEditor()
    setManage(!!inspect || (preview && !located))
    if (preview) { setPrevious(current); setMessage(saveMode==='once'?'仅用于本次':saveMode==='copy'?'已另存为新规则':'已更新原规则') }


  }
  async function saveTransfer(next:Roster) {
    if(draftEditor){draftEditor.save(next);return}
    templateRoster(next)
    if(preview) setPrevious(current)
    if(!inspect && onSaveCurrent) onSaveCurrent({...workspace,roster:{name:workspace.roster?.name || name || '当前考勤规则',plan:next}})
    if(inspect)await onApply({...workspace,roster:{name:name||'当前考勤规则',plan:next}})
    setPlan(next)
    setManage(!!inspect || preview)
    closeEditor()

  }
  async function undoTransfer(row:ShiftTransfer) {
    if(await confirmAttendanceAction(inspect ? '删除后，调出日与调入日的排班一起恢复。' : '撤销后，两个日期的排班一起恢复。',(inspect || !preview) ? '删除临时调班' : '撤销临时调班',(inspect || !preview) ? '确认删除' : '确认撤销')){
      const next={...current,transfers:current.transfers?.filter(r=>r.id!==row.id)}
      const affectedIds = new Set(row.members.map(member => member.id))
      const project = { ...workspace, roster: { name, plan: next } }
      for (const e of source.employees.filter(employee => affectedIds.has(employee.id))) for (const d of [row.from, row.to]) {
        const dependsOnDate = next.transfers?.some(other => (other.from === d || other.to === d) && other.members.some(member => member.id === e.id))
        if (!dependsOnDate) continue
        const state=resolveSchedule(project,e,d)
        if(state.issue)throw Error(e.name+' · '+d+' · '+state.issue)
      }
      await saveTransfer(next)
    }
  }
  function listRows() {
    const labels=scopeNames(source.employees)
    const project={...workspace,roster:{name,plan:current}}
    return <><div className="rules-table"><div className="rules-head"><span>适用范围 / 生效时间</span><span>班次安排</span><span>操作</span></div>
      <div role="list">{ruleListRows(current,days).map(row=>{
        const {slot,indices}=row, index=indices[0], group=current.groups[index]
        const description=slot.period==='regular'
          ? {summary:(group.label||'常规班')+' '+group.rules.points[0].scheduled+'–'+group.rules.points[3].scheduled}
          : adjustmentDescription(project,source.employees,row)
        const issue='issue' in description && description.issue
        return <div role="listitem" className="rule-grid" key={slot.period+'-'+index}>
          <div className="scope-info"><strong>{row.scopes.map(labels).join('、')}</strong><small>{slot.period==='regular'?'常规工作日':slot.period==='week'?'每'+weekdays[Number(slot.when)]:slot.when}</small></div>
          <div className="shift-info"><span>{description.summary}</span>{issue?<small role="alert">{issue}</small>:description.detail&&<small>{description.detail}</small>}</div>
          <div className={inspect?'rule-ops current-rule-actions':'rule-ops'}>
            <button type="button" className="text" disabled={busy||disabled} onClick={()=>inspect?copyRule(slot.period,index,row):setHoursRow({slot,index,row})}>{inspect?'复制':'工时预览'}</button>
            <button type="button" className="text" disabled={busy||disabled} onClick={()=>{setLocated(undefined);openRow(slot.period,index,undefined,row)}}>{issue&&!inspect?'定位并修改':'编辑'}</button>
            {inspect&&<button type="button" className="text" disabled={busy||disabled} onClick={()=>void perform(()=>deleteRule(slot.period,indices))}>删除</button>}
          </div></div>})}</div></div>
      <TransferRows list={current.transfers??[]} employees={source.employees} copy={inspect?r=>openTransfer(r,true):undefined}
        disabled={busy||disabled} edit={openTransfer} remove={r=>void perform(()=>undoTransfer(r))}/></>
  }
  /** 切回常规排班时隐藏调班字段，结束本次编辑才释放多组草稿。 */
  function changeArrangement(arrangement: Edit['period'] | 'transfer') {
    if (!edit) return
    setError('')
    setDatesOpen(false)
    if (arrangement === 'transfer') {
      setTransferDraft(existing => existing ?? { initialDates: edit.period === 'date' ? selectedDates : [] })
      setTransferActive(true)
      return
    }
    setTransferActive(false)
    if (edit.period !== arrangement) setSaveMode('once')
    if (edit.period !== arrangement) patch({
      period:arrangement, when:arrangement === 'date' ? selectedDates[0] || days[0] : '1',
      enabled:true, rest:false, label:'常规班', segments:undefined,
      start:arrangement==='regular'?workspace.rules.points[0].scheduled:'',
      end:arrangement==='regular'?workspace.rules.points[3].scheduled:''
    })
  }
  function originalRules() {
    if (!edit || edit.period !== 'date') return []
    const selected = showPicker ? scopes : [edit]
    const date = selectedDates[0] || edit.when || days[0]
    const plan = {...current, adjustments:current.adjustments.filter(row => row.period !== 'date')}
    return source.employees.filter(employee => selected.some(scope => scope.by === 'all' ||
      scope.value === (scope.by === 'employee' ? employee.id : employee.department)))
      .map(employee => resolveSchedule({...workspace, roster:{name, plan}}, employee, date))
      .filter(day => !day.issue && !day.rest).map(day => day.rules)
  }
  function beginSegments() {
    if (!edit) return
    const rules = originalRules()
    const start = edit.start || rules.map(row => row.points[0].scheduled).sort()[0] || workspace.rules.points[0].scheduled
    const end = rules.map(row => row.points[3].scheduled).sort().at(-1) || workspace.rules.points[3].scheduled
    patch({segments:[
      {kind:'work', start, end:edit.end, until:defaultDepartureLimit(edit.end)},
      {kind:'rest', start:edit.end, end}
    ]})
  }
  const graceValues = new Set(edit?.segments ? originalRules().map(row => row.graceMinutes) : [])
  const patch = (v: Partial<Edit>) => setEdit(old => old && ({ ...old, ...v }))
  function cardRows(data:Roster) {
    const project = {...workspace,roster:{name,plan:data}}
    const entries = ruleListRows(data,days)
    return scheduleRows(data,source.employees,entries,r=>adjustmentDescription(project,source.employees,r),
    r=>{const index=r.indices[0], period=r.slot.period;return {
      copy:()=>copyRule(period,index,r), edit:()=>{setLocated(undefined);openRow(period,index,undefined,r)},
      remove:()=>void perform(()=>deleteRule(period,r.indices))}},
    r=>({copy:()=>openTransfer(r,true),edit:()=>openTransfer(r),remove:()=>void perform(()=>undoTransfer(r))}))
  }
  async function applyPlan(key:string,next:Roster){
    const regular=next.groups.find(g=>g.by==='all')?.rules??workspace.rules
    const w={...workspace,rules:{...regular,workDates:workspace.rules.workDates,restDates:workspace.rules.restDates},roster:{name:key,plan:next}}
    for(const e of source.employees)for(const d of days){const issue=resolveSchedule(w,e,d).issue;if(issue)throw Error(e.name+' · '+d+' · '+issue)}
    onSaveCurrent?.(w)
    setPlan(next);setName(key);setError('')
  }
  const conflict=useMemo(()=>!draftEditor&&!inspect&&!preview&&user&&workspace.roster&&source.employees.some(e=>days.some(d=>resolveSchedule(workspace,e,d).issue)),[draftEditor,inspect,preview,user,workspace,source.employees,days])
  return <section data-inspect={inspect || undefined} className={inspect||preview?'card roster ar-page':'ar-page'}>
    {!draftEditor&&!inspect&&!preview&&<ScheduleSettings workspace={workspace} employees={source.employees}
      confirmRemove={()=>confirmAttendanceAction('从本次应用清单移除这条安排？','删除本次安排','确认删除')}
      renderEditor={(session,key)=><AttendanceReuse draftEditor={session} source={source} month={month} workspace={{...workspace,roster:{name:key,plan:session.plan}}} disabled={disabled} onApply={onApply} onPreview={()=>{}}/>} rows={cardRows(current)} plan={current} month={month} saved={saved}
      active={workspace.roster?.name??''} disabled={disabled||busy} login={user?undefined:login} loginForPlans={loginToContinue} add={()=>startEdit(all,'date','')}
      template={templateRoster} describe={cardRows} apply={applyPlan}
      store={async(key,value,previous)=>{
        if(!user && value){
          const target=await loginToContinue()
          if(!target)throw Error('方案尚未保存。')
          setSaved(await saveGuestTemplate<Saved>(target,'attendance',key,value))
          setName(key);return
        }
        setSaved(await reuseTemplates<Saved>(space,'attendance',{name:key,...value?{value}:{},expected:previous}))
        if(value){onSaveCurrent?.({...workspace,roster:{name:key,plan:current}});setName(key)}
      }} confirmDelete={key=>confirmAttendanceAction('删除已保存的方案「'+key+'」？','删除方案','确认删除')}/>}
    {conflict&&<button className="secondary" onClick={()=>{setPlan(current);setName(workspace.roster?.name || '当前考勤规则');setPrevious(undefined);setMessage('');showPreview(true)}}>查看排班异常</button>}
    {preview && user && !inspect && <RosterPreview source={source} workspace={workspace} month={month} fileName={fileName} name={name}
      rows={rows} plan={current} previous={previous} dept={dept} selectDept={setDept} receipt={message}
      manage={()=>setManage(true)} edit={()=>startEdit(dept?{by:'department',value:dept}:all,'regular','')}
      details={setDetail} locate={locate} showIssues={()=>setIssuesOpen(true)} back={()=>{if(previous)onSaveCurrent?.({...workspace,roster:{name:name||'当前考勤规则',plan:current}});showPreview(false)}}
      apply={()=>void perform(()=>onApply({...workspace,roster:{name:name||'当前考勤规则',plan:current}}))}
      disabled={disabled} busy={busy}/>}
    {hoursDate && <DateHours days={rows} date={hoursDate} close={()=>setHoursDate('')}/>}
    {detail && <Sheet title={detail.name + ' · ' + detail.id} close={() => setDetail(undefined)}>
      <div className="calendar-scroll">
        <table>
          <thead>
            <tr>
              <th>日期</th>
              <th>匹配班次</th>
              <th>匹配依据</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>{rows.filter(r => r.employee.id === detail.id).map(t => <tr key={t.date}>
            <td>{t.date} {weekdays[new Date(t.date+'T00:00:00Z').getUTCDay()]}</td>
            <td>{scheduleTime(t.schedule)}{t.schedule.segments&&<button className="text" onClick={()=>{setDetail(undefined);setHoursDate(t.date)}}>工时预览</button>}</td>
            <td>{t.schedule.issue || t.schedule.reason}</td>
            <td>
              <button className="secondary" onClick={() => {
                setDetail(undefined)
                if (t.schedule.issue) locate(t); else {
                  const index = current.adjustments.findIndex(a => a.by === 'employee' && a.value === t.employee.id && a.period === 'date' && a.when === t.date)
                  if (index >= 0) {
                    setLocated(undefined)
                    openRow('date', index)
                  }
                  else startEdit({ by: 'employee', value: t.employee.id }, 'date', t.date)
                }
              }}>调整</button>
            </td>
          </tr>)}</tbody>
        </table>
      </div>
    </Sheet>}

    {issuesOpen && <Sheet title="本月排班异常" close={() => setIssuesOpen(false)}>
      <ul className="roster-rules">{issues.map(t => <li key={JSON.stringify([t.employee.id, t.date])}>
        <span>
          {t.employee.department} ·
          {t.employee.name} ·
          {t.date}
          <br />
          {t.schedule.issue}
        </span>
        <button className="secondary" onClick={() => locate(t)}>定位并修改</button>
      </li>)}</ul>
    </Sheet>}

    {(manage || inspect) && !edit && !hoursRow && <Sheet className="roster-list-dialog" title={name || "当前考勤规则"} close={() => {setManage(false);closeInspector?.()}}>
      {listRows()}
      {!inspect && <p>执行优先级 {priorityText} 上下班时间分别匹配，留空沿用下一层。</p>}
      <div className="actions"><button className="primary" onClick={()=>startEdit(all,'date','')}>＋ 增加</button><button onClick={()=>{setManage(false);closeInspector?.()}}>关闭</button></div>
      {error && <p role="alert">{error}</p>}
    </Sheet>}

    {hoursRow && <RuleHoursPreview {...hoursRow} plan={current} workspace={workspace} employees={source.employees} dates={days} close={()=>setHoursRow(undefined)}/>}
    {collision && <DateCollision data={collision} back={()=>setCollision(undefined)} keep={closeEditor}
      replace={()=>void perform(()=>persistEdit(collision.next))} busy={busy}/>}
    {edit && !collision && <Sheet className={transfer ? 'roster-editor-dialog st-transfer-editor' : 'roster-editor-dialog'}
      title={draftEditor?(draftEditor.copy?'复制考勤规则':'编辑考勤规则'):located ? '定位并修改' : edit.copyIndex !== undefined || transfer?.copyFrom ? '复制考勤规则' : transfer?.original || edit.index !== undefined ? '编辑考勤规则' : '增加考勤规则'}
      busy={busy} close={closeEditor}>
      <p className="editor-name">规则名称<strong>{name || '当前考勤规则'}</strong></p>
      <form onSubmit={e => {
        e.preventDefault()
        if (transfer) {
          const submit = transferSubmit.current
          if (submit && transferReady) void perform(() => saveTransfer(submit()))
        } else void perform(applyEdit)
      }}><fieldset className="editor-fields" disabled={busy}>

        {located && <div className="issue-place"><strong>{located.employee.name} · {located.employee.id} · {located.date}</strong><p>{located.schedule.issue}</p>
          {(edit.replace?.length??0)>1 && <label>采用的安排
            <select data-roster-focus value={choice} onChange={e=>{
              const value=e.target.value
              setChoice(value)
              if(value) openRow(edit.period,value==='custom'?edit.replace![0]:Number(value),edit.replace)
            }}><option value="">请选择</option>{edit.replace!.map(i=>{
              const row=edit.period==='regular'?current.groups[i].rules:current.adjustments[i]
              return <option key={i} value={i}>{'points' in row?row.points[0].scheduled+'–'+row.points[3].scheduled:adjustmentSummary(row)}</option>
            })}<option value="custom">自定义时间</option></select></label>}
        </div>}
        <div className="edit-grid">
        {showPicker ? <RuleScopePicker {...scopeProps} /> : located ? <label>适用范围
          <select disabled value={JSON.stringify([edit.by,edit.value])}>
            <option value={JSON.stringify(['all',''])}>全体员工</option>
            {[...new Set(source.employees.map(p=>p.department))].filter(Boolean).map(d=><option key={d} value={JSON.stringify(['department',d])}>{d}（部门）</option>)}
            {source.employees.map(p=><option key={p.id} value={JSON.stringify(['employee',p.id])}>{p.name}（{p.id}）</option>)}
          </select></label> : <label>适用范围<input readOnly value={scopeNames(source.employees)(edit)} /></label>}

        <label>安排方式
          <select disabled={!!draftEditor || edit.index !== undefined || edit.copyIndex !== undefined || !!located || !!transfer?.original || !!transfer?.copyFrom} value={transfer ? 'transfer' : edit.period}
            onChange={e => changeArrangement(e.target.value as Edit['period'] | 'transfer')}>
            <option value="regular">常规工作日</option>
            <option value="week">每周重复</option>
            <option value="date">仅指定日期</option>
            {showPicker && !edit.listRow && !draftEditor && <option value="transfer">临时调班</option>}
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
          <select value={edit.enabled === false ? 'inherit' : edit.rest ? 'rest' : 'work'} onChange={e => patch({ enabled:e.target.value!=='inherit',rest:e.target.value==='rest' })}>
            {(showPicker || located) && <option value="inherit">沿用原安排</option>}
            <option value="work">调整班次</option>
            <option value="rest">排休</option>
          </select>
        </label>}

        {edit.period === 'date' && showPicker && datesOpen && <RosterDatePanel id={datePanelId} dates={selectedDates} days={days}
          close={()=>setDatesOpen(false)} change={next=>{setSelectedDates(next);setError('');if(next.length)patch({when:next[0]})}}/>}
        </>}
        </div>
        {transferDraft && <fieldset className="st-fields-container" hidden={!transfer} disabled={!transfer || busy} style={{display: transfer ? 'block' : 'none'}}>
          <ShiftTransferFields workspace={workspace} plan={current} days={days} employees={source.employees}
            scopes={scopes} initialDates={transferDraft.initialDates} original={transferDraft.original} copyFrom={transferDraft.copyFrom} submitRef={transferSubmit} onReady={setTransferReady}/>
        </fieldset>}
        {!transfer && <>
        {edit.period === 'regular' && showPicker && <label className="inline-control">
          <input type="checkbox" checked={edit.enabled !== false} onChange={e=>patch({enabled:e.target.checked})}/>为此范围指定班次</label>}
        {edit.period === 'date' && edit.enabled !== false && !edit.rest && edit.segments ? <DateSegments rows={edit.segments} grace={graceValues.size === 1 ? [...graceValues][0] : undefined} change={segments => patch({segments})}/> : <fieldset disabled={edit.enabled === false || edit.rest} className="shift-times">
          {edit.period === 'regular' && <label>班次名称<input required maxLength={20} value={edit.label ?? '常规班'} onChange={e=>patch({label:e.target.value})}/></label>}
          <label>上班时间
            <input data-roster-focus={located && !edit.replace?.length ? true : undefined} type="time" step="1" value={edit.start} onChange={e => patch({ start: e.target.value })} />
          </label>
          <label>下班时间
            <input type="time" step="1" value={edit.end} onChange={e => patch({ end: e.target.value })} />
          </label>
        </fieldset>}
        {edit.period === 'date' && edit.enabled !== false && !edit.rest && !edit.segments && <button type="button" className="text date-add" onClick={beginSegments}>＋ 添加时段</button>}
        <fieldset className="save-modes">
          <legend>保存方式</legend>
          {(['once','update','copy'] as const).map((mode,index) => <label key={mode} className="inline-control">
            <input type="radio" name="roster-save" value={mode} checked={mode === saveMode}
              disabled={mode !== 'once' && (edit.period === 'date' || mode === 'update' && !Object.hasOwn(saved, workspace.roster?.name ?? name))}
              onChange={() => setSaveMode(mode)}/>{['仅用于本次','更新原规则','另存为新规则'][index]}
          </label>)}
        </fieldset>
        {saveMode === 'copy' && <label>新规则名称<input required maxLength={60} value={ruleName} onChange={e=>setRuleName(e.target.value)}/></label>}
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button type="button" disabled={busy} onClick={closeEditor}>取消</button>
          <button className="primary" disabled={disabled || busy || (!!transfer && !transferReady)} type="submit">保存并预览</button>
        </div>
      </fieldset></form>
    </Sheet>}

    {!edit && !manage && error && <p role="alert">{error}</p>}
    {!manage && message && <p role="status">{message}</p>}

  </section>
}
