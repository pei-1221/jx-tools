import { DateSegmentFields } from './DateSegmentFields'
import { departureLimit, segmentLabel, validateSegments, type DateSegment } from '../domain/attendance-workbench/date-segments'
import { ShiftTransferFields, TransferRows } from './ShiftTransferDialog'
import type { ShiftTransfer } from '../domain/attendance-workbench/shift-transfer'
import { confirmAttendanceAction } from '../attendance/attendanceWindows'
import { RuleScopePicker, sameScope } from './RuleScopePicker'
import { RuleHoursPreview, type RuleSlot } from './RuleHoursPreview'
import { RosterDialog as Sheet } from './RosterDialog'
import { openAttendanceHelp } from '../attendance/AttendanceHelp'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {saveGuestTemplate} from './guest-save'
import { useAccount } from '../account/context'
import { reuseTemplates } from '../domain/local-project'
import type { AttendanceSource, AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'
import { monthDates } from '../domain/attendance-workbench/time'
import { priorityText, resolveSchedule, scopeText, templateRoster, weekdays } from '../domain/attendance-workbench/roster'
import type { Roster, Schedule, Scope, ShiftGroup } from '../domain/attendance-workbench/roster'
import './attendance-reuse.css'
import './current-rule-actions.css'
import { ScheduleSettings, scheduleRows } from './ScheduleSettings'
import type { DraftEditor } from './single-arrangements'
import './schedule-settings.css'

type Saved = Roster | ShiftGroup[]
type Target = { employee: Employee; date: string; schedule: Schedule }
type Edit = Scope & { segments?: DateSegment[]; period: 'regular' | 'week' | 'date'; when: string; start: string; end: string; rest: boolean; index?: number; replace?: number[]; copyIndex?: number }
type Props = { draftEditor?:DraftEditor; onSaveCurrent?: (w:AttendanceWorkspace)=>void; inspect?: boolean; closeInspector?: () => void; source: AttendanceSource; workspace: AttendanceWorkspace; month: string; disabled: boolean; onApply: (w: AttendanceWorkspace) => Promise<void>; onPreview: (v: boolean) => void }
const all: Scope = { by: 'all', value: '' }
/** 显示员工当天的最终班次及生效依据。 */
function scheduleTime(s: Schedule) {
  if (s.issue) return '待修正'
  if (s.rest) return s.scheduledRest ? '全天排休' : '休息日'
  if (s.segments) return segmentLabel(s.segments)
  return s.rules.points[0].scheduled + '–' + s.rules.points[3].scheduled
}
/** 现有项目草稿、可复用模板与单日排班分别保存，预览通过后进入原人工核对流程。 */
export function AttendanceReuse({ draftEditor, onSaveCurrent, inspect, closeInspector, source, workspace, month, disabled, onApply, onPreview }: Props) {
  const { user, space, login,loginToContinue } = useAccount()
  const [saved, setSaved] = useState<Record<string, Saved>>({}), [name, setName] = useState(workspace.roster?.name ?? ''), [selection, select] = useState('')
  const [plan, setPlan] = useState<Roster | null>(() => workspace.roster ? { ...workspace.roster.plan, adjustments: workspace.roster.plan.adjustments.filter(a => a.period === 'week' || a.when.startsWith(month + '-')) } : null)
  const [preview, setPreview] = useState(false), [dept, setDept] = useState<string | null>(null), [date, setDate] = useState(source.punches[0]?.date ?? month + '-01')
  const [detail, setDetail] = useState<Employee>(), [edit, setEdit] = useState<Edit|undefined>(()=>draftEditor?{...draftEditor.slot,period:'date',start:draftEditor.slot.start??'',end:draftEditor.slot.end??'',rest:!!draftEditor.slot.rest}:undefined), [located, setLocated] = useState<Target>()
  const [issuesOpen, setIssuesOpen] = useState(false), [manage, setManage] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [transferDraft, setTransferDraft] = useState<{ original?: ShiftTransfer; copyFrom?: ShiftTransfer; initialDates: string[] }|undefined>(()=>draftEditor?.original?{...(draftEditor.copy?{copyFrom:draftEditor.original}:{original:draftEditor.original}),initialDates:[]}:undefined)
  const [transferActive, setTransferActive] = useState(!!draftEditor?.original)
  const transfer = transferActive ? transferDraft : undefined
  const transferSubmit = useRef<(() => Roster) | null>(null)
  const [transferReady, setTransferReady] = useState(false)
  const [selectedDates, setSelectedDates] = useState<string[]>(draftEditor?.dates.filter(Boolean)??[])
  const [datesOpen, setDatesOpen] = useState(false)
  const datePanelId = useId()
  const [scopes,setScopes] = useState<Scope[]>(draftEditor?.scopes??[])
  const [scopeOpen, setScopeOpen] = useState(false)
  const scopePanelId = useId()
  const showPicker = !!edit && edit.index === undefined && !located
  const scopeProps = { scopes, employees: source.employees, change: setScopes, panelId: scopePanelId, open: scopeOpen, toggle: (open: boolean) => {
    setScopeOpen(open)
    if (open) setDatesOpen(false)
  } }
  const [hoursRow,setHoursRow] = useState<{slot:RuleSlot;index:number}>()
  const lock = useRef(false)
  const current = useMemo(() => (preview ? plan : workspace.roster?.plan) ?? { groups: [{ ...all, rules: workspace.rules }], adjustments: [] }, [plan, preview, workspace.roster, workspace.rules])
  const days = useMemo(() => monthDates(month), [month]), departments = [...new Set(source.employees.map(e => e.department))]
  const rows = useMemo(() => !preview || !user ? [] : source.employees.flatMap(employee => days.map(date => ({ employee, date, schedule: resolveSchedule({ ...workspace, roster: { name, plan: current } }, employee, date) }))), [source, days, workspace, current, name, preview, user])
  const issues = rows.filter(r => r.schedule.issue), today = rows.filter(r => r.date === date && (dept === null || dept === r.employee.department))
  const keys = Object.keys(saved), selected = Object.hasOwn(saved, selection) ? selection : keys[0]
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
  async function saveTemplate(copy: boolean) {
    const key = (copy ? name : selected)?.trim()
    if (!key || (copy && Object.hasOwn(saved, key))) throw Error('请填写尚未使用的规则名称。')
    const value = templateRoster(current)
    setSaved(await reuseTemplates<Saved>(space, 'attendance', { name: key, value, ...(copy ? {} : { expected: saved[key] }) }))
    select(key)
    setName(key)
    setMessage('已保存「' + key + '」。单日安排仅用于当前考勤。')
  }
  function resetTransfer() {
    setTransferActive(false)
    setTransferDraft(undefined)
    setTransferReady(false)
    transferSubmit.current = null
  }
  function closeEditor() {
    if(draftEditor){draftEditor.close();return}
    resetTransfer()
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
  function openRow(period: Edit['period'], index: number, replace?: number[]) {
    resetTransfer()
    setScopeOpen(false)
    setDatesOpen(false)
    setSelectedDates([])

    if (period === 'regular') {
      const g = current.groups[index]
      setEdit({ ...g, period, index, when: '', start: g.rules.points[0].scheduled, end: g.rules.points[3].scheduled, rest: false, replace })
    } else {
      const a = current.adjustments[index]
      setEdit({ ...a, index, start: a.start ?? '', end: a.end ?? '', rest: !!a.rest, replace })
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
  function copyRule(period: Edit['period'], index: number) {
    const row = period === 'regular' ? current.groups[index] : current.adjustments[index]
    startEdit(row, period, 'when' in row ? row.when : '')
    setScopes([{by:row.by, value:row.value}])
    setEdit({...row, period, when:'when' in row ? row.when : '', copyIndex:index,
      start:'rules' in row ? row.rules.points[0].scheduled : row.start ?? '',
      end:'rules' in row ? row.rules.points[3].scheduled : row.end ?? '',
      rest:'rest' in row && !!row.rest})
  }
  async function deleteRule(period: Edit['period'], index: number) {
    if (!await confirmAttendanceAction('确认删除这条规则？', '删除规则', '确认删除')) return
    const next = period === 'regular' ? {...current, groups:current.groups.filter((_, i) => i !== index)}
      : {...current, adjustments:current.adjustments.filter((_, i) => i !== index)}
    await saveTransfer(next)
  }
  function locate(t: Target) {
    resetTransfer()
    setSelectedDates([])
    setDatesOpen(false)
    setScopeOpen(false)
    setIssuesOpen(false)
    setManage(false)
    setDetail(undefined)
    setDate(t.date)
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
    const { by, value, period, when, start, end, rest, index, replace } = edit
    const next = { ...current }
    const bulk = index === undefined && !located
    const targets = bulk ? scopes : [{by,value}]
    if (!targets.length) throw Error('请选择适用范围。')
    const effectiveDates = period === 'date' && bulk ? selectedDates : [when]
    if (period === 'date' && (!effectiveDates.length || effectiveDates.some(d => !days.includes(d)))) {
      throw Error('请选择本月日期。')
    }
    const segments = period === 'date' && !rest ? edit.segments : undefined
    if (segments) validateSegments(segments)
    function checkCoverage(plan: Roster) {
      if (!segments) return
      const w = {...workspace, roster:{name,plan}}
      for (const date of effectiveDates) for (const person of source.employees) {
        if (!targets.some(t => t.by === 'all' || t.value === (t.by === 'department' ? person.department : person.id))) continue
        const schedule = resolveSchedule(w, person, date)
        if (schedule.issue) throw Error(person.name + ' ' + date + ' · ' + schedule.issue)
      }
    }
    if(draftEditor){
      const seed=draftEditor.slot
      const unchanged=!!seed.rest===rest && (seed.start??'')===start && (seed.end??'')===end
      const setting=segments?{segments}:unchanged && !seed.segments?seed:rest?{rest:true}:{...(start?{start}:{}),...(end?{end}:{})}
      const entries=effectiveDates.flatMap(when=>targets.map(scope=>({...setting,...scope,period:'date' as const,when})))
      checkCoverage({...current,adjustments:[...current.adjustments.filter(a=>a.period==='week'),...entries]})
      draftEditor.save({...current,adjustments:entries});return
    }
    const matches = (row: Scope) => targets.some(scope => sameScope(scope, row))
    const existing = period === 'regular' ? current.groups.filter(matches) : current.adjustments.filter(row =>
      matches(row) && row.period === period && effectiveDates.includes(row.when))
    if (edit.copyIndex !== undefined && existing.length) throw Error('这个范围和生效时间已有规则，请调整副本后再保存。')
    if (bulk && existing.length) {
      const labels = existing.map(row => scopeText(row) + ('period' in row && row.period === 'date' ? ' · '+row.when : ''))
      if (!await confirmAttendanceAction(labels.join('、')+' 已有安排。采用新安排？','替换已有安排','替换安排')) return
    }
    if (period === 'regular') {
      const removed = replace ?? (index === undefined ? [] : [index])
      const groups = targets.map(scope=>{
        const originalIndex = edit.copyIndex ?? index
        const base=(originalIndex===undefined?current.groups.find(g=>sameScope(g,scope)):current.groups[originalIndex])?.rules ?? workspace.rules
        return {...(originalIndex === undefined ? {} : current.groups[originalIndex]),...scope,rules:{...base, points:base.points.map((p,i)=>({...p,scheduled:(i===0?start:i===3?end:'')||p.scheduled})) as typeof base.points,workDates:[],restDates:[]}}
      })
      next.groups=[...current.groups.filter((row,i)=>!removed.includes(i)&&!(bulk&&matches(row))),...groups]
    } else {
      if (!rest && !start && !end && period==='week') throw Error('请填写要调整的时间。')
      const removed = replace ?? (index === undefined ? [] : [index])
      const remaining = current.adjustments.filter((a, i) => !removed.includes(i) && !(bulk && existing.some(row => row === a)))
      const changes = segments ? {segments} : rest ? { rest: true } : { ...(start ? {start} : {}), ...(end ? {end} : {}) }
      const entries = effectiveDates.flatMap(date => targets.map(scope => ({ ...scope, period, when: date, ...changes })))
      next.adjustments = [...remaining, ...entries]
    }
    templateRoster(next)
    checkCoverage(next)
    if(!inspect && onSaveCurrent) onSaveCurrent({...workspace,roster:{name:workspace.roster?.name || name || '当前考勤规则',plan:next}})
    if(inspect) await onApply({...workspace,roster:{name:name || '当前考勤规则',plan:next}})
    setPlan(next)
    closeEditor()
    setManage(!!inspect || preview)
    setMessage('已更新本次排班。')
    if (period === 'date') setDate(effectiveDates[0])

  }
  async function saveTransfer(next:Roster) {
    if(draftEditor){draftEditor.save(next);return}
    templateRoster(next)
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
    return <><ul className="roster-rules">{[...current.groups.map((g, i) => ({ label: scopeText(g) + ' · 常规工作日', time: g.rules.points[0].scheduled + '–' + g.rules.points[3].scheduled, i, period: 'regular' as const })), ...current.adjustments.map((a, i) => ({ label: scopeText(a) + ' · ' + (a.period === 'week' ? '每' + weekdays[Number(a.when)] : a.when), time: a.rest ? '全天排休' : a.segments ? segmentLabel(a.segments) : (a.start || '沿用') + '–' + (a.end || '沿用'), i, period: a.period }))].map(row => <li key={row.period + row.i}>
      <span>{row.label} {row.time}</span>
      {inspect ? <span className="current-rule-actions">
        <button type="button" className="text" disabled={busy || disabled} onClick={() => copyRule(row.period, row.i)}>复制</button>
        <button type="button" className="text" disabled={busy || disabled} onClick={() => {setLocated(undefined); openRow(row.period, row.i)}}>编辑</button>
        <button type="button" className="text" disabled={busy || disabled} onClick={() => void perform(() => deleteRule(row.period, row.i))}>删除</button>
      </span> : <><button className="secondary" onClick={() => {
        const slot = row.period==='regular'?{...current.groups[row.i],period:row.period,when:''}:current.adjustments[row.i]
        setHoursRow({slot,index:row.i})
      }}>工时预览</button>
      <button className="secondary" onClick={() => {
        setLocated(undefined)
        openRow(row.period, row.i)
      }}>编辑</button></>}
      {!inspect && <button className="secondary" onClick={() => {
        setPlan(row.period === 'regular' ? { ...current, groups: current.groups.filter((_, i) => i !== row.i) } : { ...current, adjustments: current.adjustments.filter((_, i) => i !== row.i) })
        setLocated(undefined)
      }}>移除</button>}
    </li>)}</ul><TransferRows list={current.transfers||[]} employees={source.employees} copy={inspect ? r => openTransfer(r,true) : undefined} disabled={inspect && (busy || disabled)} edit={openTransfer} remove={r=>void perform(()=>undoTransfer(r))}/></>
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
    if (edit.period !== arrangement) patch({ period: arrangement, when: arrangement === 'date' ? selectedDates[0] || '' : '1', rest: false })
  }
  const canSplit = !!edit && !transfer && edit.period === 'date' && !edit.rest
  const baseForSplit = {...workspace,roster:{name,plan:{...current,adjustments:current.adjustments.filter(a=>a.period==='week')}}}
  const splitDate = (showPicker ? selectedDates[0] : edit?.when) || ''
  const splitScopes = showPicker ? scopes : edit ? [edit] : []
  const splitRules = canSplit && splitDate ? source.employees.filter(person => splitScopes.some(t =>
    t.by==='all' || t.value===(t.by==='department'?person.department:person.id)))
    .map(person=>resolveSchedule(baseForSplit,person,splitDate)).filter(s=>!s.issue && !s.rest).map(s=>s.rules) : []
  const graceValues = new Set(splitRules.map(r=>r.graceMinutes))
  function startSegments() {
    if (!edit) return
    const start = edit.start || splitRules.map(r=>r.points[0].scheduled).sort()[0] || workspace.rules.points[0].scheduled
    const end = splitRules.map(r=>r.points[3].scheduled).sort().at(-1) || workspace.rules.points[3].scheduled
    patch({segments:[{kind:'work',start,end:edit.end,until:departureLimit(edit.end)},{kind:'rest',start:edit.end,end}]})
  }
  const patch = (v: Partial<Edit>) => setEdit(old => old && ({ ...old, ...v }))
  function cardRows(data:Roster) {
    const entries=[...data.groups.map((g,i)=>({slot:{...g,period:'regular' as const,when:''},scopes:[g],indices:[i]})),
      ...data.adjustments.map((g,i)=>({slot:g,scopes:[g],indices:[i]})).filter(r=>r.slot.period==='week'||days.includes(r.slot.when))]
    return scheduleRows(data,source.employees,entries, r=>{
      const a=data.adjustments[r.indices[0]]
      return {summary:a.rest?'全天排休':a.segments?segmentLabel(a.segments):(a.start||'沿用')+'–'+(a.end||'沿用')}
    },r=>{const index=r.indices[0], period=r.slot.period;return {
      copy:()=>copyRule(period,index), edit:()=>{setLocated(undefined);openRow(period,index)},
      remove:()=>void perform(()=>deleteRule(period,index))}},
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
  return <section className={inspect||preview?'card roster ar-page':'ar-page'}>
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
    {conflict&&<button className="secondary" onClick={()=>{setPlan(current);showPreview(true)}}>查看排班异常</button>}
    <div hidden={inspect||!preview}><h2>考勤规则复用预览</h2>
    {!user ? <button className="secondary" onClick={login}>登录使用</button> : <fieldset disabled={disabled || busy}>
      {preview && <><div className="roster-tools">
        <strong>{name || '当前排班'}</strong>
        <button className="secondary" onClick={() => setManage(true)}>查看与编辑规则</button>
        <button className="secondary" onClick={() => startEdit()}>添加安排</button>
      </div>
        <p>
          <b>执行优先级</b>
          {priorityText}
          <button className="secondary" onClick={() => openAttendanceHelp('roster')}>使用帮助</button>
        </p>
        {!!issues.length && <div className="roster-warn" role="alert">
          <div>
            <b>{issues.length} 条排班异常</b>
            {issues[0].employee.department} ·
            {issues[0].employee.name} ·
            {issues[0].date} ·
            {issues[0].schedule.issue}
          </div>
          <button className="secondary" onClick={() => issues.length === 1 ? locate(issues[0]) : setIssuesOpen(true)}>{issues.length === 1 ? '定位并修改' : '查看异常'}</button>
        </div>}
        <label>预览日期
          <input type="date" min={days[0]} max={days.at(-1)} value={date} onChange={e => {
            if (days.includes(e.target.value)) setDate(e.target.value)
          }} />
        </label>
        <div className="roster-grid">
          <aside>
            <h3>部门汇总</h3>
            {[null, ...departments].map(d => {
              const staff = source.employees.filter(p => d === null || p.department === d), count = new Set(issues.filter(x => d === null || x.employee.department === d).map(x => x.employee.id)).size
              return <button key={JSON.stringify(d)} className="secondary" aria-pressed={dept === d} onClick={() => setDept(d)}>
                {d === null ? '全部部门' : d || '未提供部门'}
                {staff.length} 人
                <small>{count ? '待修正 ' + count + ' 人' : '已匹配'}</small>
              </button>
            })}
          </aside>
          <div>
            <h3>人员明细</h3>
            <div className="roster-scroll">
              <table>
                <thead>
                  <tr>
                    <th>员工 / 工号</th>
                    <th>部门</th>
                    <th>班次</th>
                    <th>生效规则</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>{today.map(t => <tr key={t.employee.id} className={located?.employee.id === t.employee.id && located.date === date ? 'roster-located' : ''}>
                  <td>{t.employee.name}{t.employee.name !== t.employee.id && <> · {t.employee.id}</>}</td>
                  <td>{t.employee.department || '—'}</td>
                  <td>{scheduleTime(t.schedule)}</td>
                  <td>{t.schedule.issue || t.schedule.reason}</td>
                  <td>
                    <button className="secondary" onClick={() => t.schedule.issue ? locate(t) : setDetail(t.employee)}>{t.schedule.issue ? '定位并修改' : '查看'}</button>
                  </td>
                </tr>)}</tbody>
              </table>
            </div>
          </div>
        </div>
        <div className="roster-tools">
          <button className="secondary" onClick={() => showPreview(false)}>返回规则</button>
          <button disabled={!!issues.length} onClick={() => void perform(() => onApply({ ...workspace, roster: { name: name || '当前排班', plan: current } }))}>进入人工核对</button>
        </div>
      </>}</fieldset>}</div>

    {detail && <Sheet title={detail.name + ' · ' + detail.id} close={() => setDetail(undefined)}>
      <div className="roster-scroll">
        <table>
          <thead>
            <tr>
              <th>日期</th>
              <th>班次</th>
              <th>生效规则</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>{rows.filter(r => r.employee.id === detail.id).map(t => <tr key={t.date}>
            <td>{t.date}</td>
            <td>{scheduleTime(t.schedule)}</td>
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
      <div className="actions"><button className="primary" onClick={()=>startEdit(all,'date','')}>＋ 增加</button><button onClick={()=>{setManage(false);closeInspector?.()}}>关闭</button></div>
      {!inspect && <div className="roster-tools">
        <label>规则名称
          <input value={name} maxLength={60} onChange={e => setName(e.target.value)} />
        </label>
        <button disabled={busy || !name.trim()} onClick={() => void perform(() => saveTemplate(true))}>另存为新规则</button>
        {selected && name === selected && <button disabled={busy} className="secondary" onClick={() => void perform(() => saveTemplate(false))}>更新原规则</button>}
        {selected && name === selected && <button disabled={busy} className="secondary" onClick={() => void perform(async () => {
          setSaved(await reuseTemplates<Saved>(space, 'attendance', { name: selected, expected: saved[selected] }))
          setName('')
          select('')
          setManage(false)
          setMessage('已删除本机模板。')
        })}>删除模板</button>}
      </div>}
      <small>单日调整仅用于当前考勤。每周安排随模板保存。</small>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </Sheet>}

    {hoursRow && <RuleHoursPreview {...hoursRow} plan={current} workspace={workspace} employees={source.employees} dates={days} close={()=>setHoursRow(undefined)}/>}
    {edit && <Sheet className={transfer ? 'roster-editor-dialog st-transfer-editor' : 'roster-editor-dialog'}
      title={draftEditor?(draftEditor.copy?'复制考勤规则':'编辑考勤规则'):located ? '定位并修改' : edit.copyIndex !== undefined || transfer?.copyFrom ? '复制考勤规则' : transfer?.original || edit.index !== undefined ? '编辑考勤规则' : '增加考勤规则'}
      busy={busy} close={closeEditor}>
      <p className="editor-name">规则名称 <strong>{name || '当前考勤规则'}</strong></p>
      <form className="editor-fields" onSubmit={e => {
        e.preventDefault()
        if (transfer) {
          const submit = transferSubmit.current
          if (submit && transferReady) void perform(() => saveTransfer(submit()))
        } else void perform(applyEdit)
      }}>

        {located && <p className="roster-warn">{located.employee.department} · {located.employee.name} · {located.employee.id} · {located.date} {located.schedule.issue}</p>}

        {edit.replace && edit.replace.length > 1 && <label>采用的安排
          <select data-roster-focus aria-label="采用的安排" value={edit.index} onChange={e => openRow(edit.period, Number(e.target.value), edit.replace)}>{edit.replace.map(i => {
            const a = edit.period === 'regular' ? current.groups[i].rules : current.adjustments[i]
            return <option key={i} value={i}>{'points' in a ? a.points[0].scheduled + '–' + a.points[3].scheduled : a.rest ? '全天排休' : a.segments ? segmentLabel(a.segments) : (a.start || '沿用') + '–' + (a.end || '沿用')}</option>
          })}</select>
        </label>}

        <div className="edit-grid">
        {showPicker ? <RuleScopePicker {...scopeProps} /> : <label>适用范围<input readOnly value={scopeText(edit)} /></label>}

        <label>安排方式
          <select disabled={!!draftEditor || edit.index !== undefined || edit.copyIndex !== undefined || !!located || !!transfer?.original || !!transfer?.copyFrom} value={transfer ? 'transfer' : edit.period}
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
        {!transfer && <>
        {canSplit && edit.segments && <DateSegmentFields rows={edit.segments} grace={graceValues.size===1?[...graceValues][0]:undefined} change={segments=>patch({segments})}/>}
        {!edit.rest && !(canSplit && edit.segments) && <div className="shift-times">
          <label>上班时间
            <input data-roster-focus={located && !edit.replace?.length ? true : undefined} type="time" step="1" value={edit.start} onChange={e => patch({ start: e.target.value })} />
          </label>
          <label>下班时间
            <input type="time" step="1" value={edit.end} onChange={e => patch({ end: e.target.value })} />
          </label>
        </div>}

        {canSplit && !edit.segments && <button type="button" className="text date-add" onClick={startSegments}>＋ 添加时段</button>}
        <small>{edit.period === 'date' ? '仅调整指定日期。' : '时间留空时沿用原班次。'}</small>
        </>}
        <div className="actions">
          <button type="button" className="secondary" disabled={busy} onClick={closeEditor}>取消</button>
          <button disabled={disabled || busy || (!!transfer && !transferReady)} type="submit">保存并预览</button>
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
    </Sheet>}

    {!edit && !manage && error && <p role="alert">{error}</p>}
    {!manage && message && <p role="status">{message}</p>}

  </section>
}
