import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { resolveSchedule, type Roster, type Scope } from '../domain/attendance-workbench/roster'
import {
  getTransferBands, previewTransferGroups, scheduledParts, spanLabel,
  type ShiftTransfer, type TransferBand, type TransferGroupForm,
} from '../domain/attendance-workbench/shift-transfer'
import type { AttendanceWorkspace, Employee } from '../domain/attendance-workbench/types'
import { length } from '../domain/attendance-workbench/time'
import './shift-transfer.css'

type Draft = TransferGroupForm & { key: number }
type FieldsProps = {
  workspace: AttendanceWorkspace
  plan: Roster
  days: string[]
  employees: Employee[]
  scopes: Scope[]
  initialDates?: string[]
  original?: ShiftTransfer
  copyFrom?: ShiftTransfer
  submitRef: RefObject<(() => Roster) | null>
  onReady: (ready: boolean) => void
}

/** 整班和指定时段共用同一份草稿；切换范围时保留尚未提交的时间。 */
function emptyBand(): TransferBand {
  return { start: '', end: '', newStart: '', newEnd: '' }
}
function newGroup(key: number, from = ''): Draft {
  return { key, from, to: '', whole: true, bands: [emptyBand()] }
}

/** 支持连续输入 930、1430，以及带全角冒号的时间。 */
function normalizeClock(value: string) {
  let t = value.trim().replace(/：/g, ':')
  if (/^\d{3,4}$/.test(t)) t = t.padStart(4, '0').replace(/^(\d\d)(\d\d)$/, '$1:$2')
  return t.replace(/^(\d):/, '0$1:').replace(/^(\d\d:\d\d):00$/, '$1')
}

function durationText(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return [minutes >= 60 && Math.floor(minutes / 60) + ' 小时', minutes % 60 && (minutes % 60) + ' 分钟', seconds % 60 && (seconds % 60) + ' 秒'].filter(Boolean).join(' ') || '0 小时'
}
function dateText(date: string, weekday = false) {
  const label = Number(date.slice(5, 7)) + ' 月 ' + Number(date.slice(-2)) + ' 日'
  return weekday ? label + '（周' + '日一二三四五六'[new Date(date + 'T12:00:00Z').getUTCDay()] + '）' : label
}
function timesText(bands: TransferBand[], incoming: boolean) {
  return bands.map(b => incoming ? b.newStart + '–' + b.newEnd : b.start + '–' + b.end).join('、')
}

/** 摘要保留调出与调入时间不同的情况，避免短班被显示成原班次。 */
function foldedTiming(group: TransferGroupForm) {
  if (group.whole) return '整班'
  const from = timesText(group.bands, false)
  const to = timesText(group.bands, true)
  return from === to ? from : from + ' → ' + to
}

/** 一个保存单元对应一对日期，两个日期和多个时段同时更新。 */
export function ShiftTransferFields({workspace, plan, days, employees, scopes, original, copyFrom, initialDates = [], submitRef, onReady}: FieldsProps) {
  const fieldId = useId()
  const seq = useRef(1)
  const panel = useRef<HTMLDivElement>(null)
  const requestedFocus = useRef<string | null>(null)
  const [datePool] = useState(() => initialDates.filter(d => days.includes(d)))
  const [groups, setGroups] = useState<Draft[]>(() => {
    const seed = original ?? copyFrom
    if (!seed) return [newGroup(0, datePool.length === 1 ? datePool[0] : '')]
    const bands = getTransferBands(seed)
    return [{key: 0, from: seed.from, to: seed.to, whole: seed.whole, bands: bands.length ? bands : [emptyBand()]}]
  })
  const [expanded, setExpanded] = useState(0)
  const selected = employees.filter(e => scopes.some(s =>
    s.by === 'all' || s.value === (s.by === 'department' ? e.department : e.id)))
  const existing = (plan.transfers || []).filter(r => r.id !== original?.id)
  const project = {...workspace, roster: {name: workspace.roster?.name || '', plan: {...plan, transfers: existing}}}
  const resolve = (e: Employee, d: string) => resolveSchedule(project, e, d)
  const forms = groups.map(({from, to, whole, bands}) => ({from, to, whole, bands}))
  const preview = previewTransferGroups(forms, selected, resolve, days[0]?.slice(0, 7) || '', existing)
  const missingScope = scopes.some(s => s.by === 'employee' && !employees.some(e => e.id === s.value))
  const ready = preview.ready && !missingScope && groups.length > 0

  /** 公共保存按钮总是读取当前草稿；无效或已卸载的表单没有提交函数。 */
  useImperativeHandle<(() => Roster) | null, (() => Roster) | null>(submitRef, () => {
    if (!ready) return null
    return () => {
      const additions = preview.groups.map((g, i) => {
        if (!g.transfer) throw Error('请核对调班安排。')
        const id = i === 0 && original ? original.id : Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('')
        return {...g.transfer, id}
      })
      const transfers = [...(plan.transfers || [])]
      if (original) {
        const position = transfers.findIndex(t => t.id === original.id)
        if (position < 0) throw Error('原调班记录已更新，请重新打开规则。')
        transfers.splice(position, 1, ...additions)
      } else transfers.push(...additions)
      const next = {...plan, transfers}
      const updatedProject = {...project, roster: {...project.roster, plan: next}}
      const changed = new Set([...groups.flatMap(g => [g.from, g.to]), ...(original ? [original.from, original.to] : [])])
      for (const d of changed) {
        for (const id of new Set(transfers.filter(t => t.from === d || t.to === d).flatMap(t => t.members.map(m => m.id)))) {
          const e = employees.find(person => person.id === id)
          if (!e) continue
          const day = resolveSchedule(updatedProject, e, d)
          if (day.issue) throw Error(e.name + ' · ' + d + ' · ' + day.issue)
        }
      }
      return next
    }
  })
  useLayoutEffect(() => {
    onReady(ready)
    return () => onReady(false)
  }, [ready, onReady])
  useLayoutEffect(() => {
    const selector = requestedFocus.current
    if (selector) {
      requestedFocus.current = null
      panel.current?.querySelector<HTMLElement>(selector)?.focus()
    }
  }, [groups, expanded])

  function changeGroup(key: number, edit: (g: Draft) => Draft) {
    setGroups(previous => previous.map(g => g.key === key ? edit(g) : g))
  }
  function addGroup() {
    const key = seq.current++
    requestedFocus.current = '[data-group-key="' + key + '"] [data-k="from"]'
    setGroups(old => [...old, newGroup(key)])
    setExpanded(key)
  }
  function removeGroup(key: number) {
    const keep = groups.filter(g => g.key !== key)
    setGroups(keep)
    if (expanded === key) setExpanded(keep.at(-1)?.key ?? -1)
  }
  function toggleOpen(key: number) {
    requestedFocus.current = '[data-group-key="' + key + '"] [data-k="from"]'
    setExpanded(key)
  }
  function changeTime(groupKey: number, index: number, field: keyof TransferBand, value: string) {
    changeGroup(groupKey, g => ({...g, bands: g.bands.map((b, i) => {
      if (i !== index) return b
      const updated = {...b, [field]: value}
      const target = field === 'start' ? 'newStart' : field === 'end' ? 'newEnd' : undefined
      if (target && (!b[target] || b[target] === b[field])) updated[target] = value
      return updated
    })}))
  }
  function timeBox(g: Draft, j: number, field: keyof TransferBand, label: string, dataKey: string) {
    return <input type="text" aria-label={label} data-k={dataKey} inputMode="numeric" autoComplete="off"
      maxLength={8} placeholder="HH:mm" value={g.bands[j][field]}
      onChange={e => changeTime(g.key, j, field, e.target.value)}
      onBlur={e => {const next = normalizeClock(e.target.value); if (next !== e.target.value) changeTime(g.key, j, field, next)}}/>
  }
  function direction(g: Draft, incoming: boolean, wholeText: string) {
    const field = incoming ? 'to' : 'from'
    const label = incoming ? '调入' : '调出'
    const restrict = !incoming && g.key === 0 && datePool.length > 1 && !g.from
    return <div className="direction-row">
      <strong>{label}</strong>
      <select aria-label={label + '日期'} data-k={field} value={g[field]} onChange={e => {
        const value = e.target.value
        changeGroup(g.key, old => ({...old, [field]: value}))
      }}>
        <option value="">{restrict ? '从已选日期中选择' : '选择日期'}</option>
        {(restrict ? datePool : days).map(d => <option key={d} value={d}>{dateText(d, true)}</option>)}
      </select>
      <div className="st-direction-times">
        {g.whole ? <span className="st-original-band">{wholeText}</span> : g.bands.map((_, j) =>
          <div className="st-time-pair" data-band={j} key={j}>
            {timeBox(g, j, incoming ? 'newStart' : 'start', label + '时段' + (j + 1) + '开始', incoming ? 'c' : 'a')}
            <span aria-hidden="true">–</span>
            {timeBox(g, j, incoming ? 'newEnd' : 'end', label + '时段' + (j + 1) + '结束', incoming ? 'd' : 'b')}
            {incoming && g.bands.length > 1 && <button type="button" className="st-remove-band" data-do="remove-band" title="移除这对时段" aria-label={'移除第 ' + (j + 1) + ' 对时段'} onClick={() =>
              changeGroup(g.key, old => ({...old, bands: old.bands.filter((__, n) => j !== n)}))}>×</button>}
          </div>)}
      </div>
    </div>
  }
  let totalOut = 0, totalIn = 0
  for (const row of preview.groups) for (const m of row.transfer?.members || []) {
    totalOut += length(m.out.map(p => p.span))
    totalIn += length(m.add.map(p => p.span))
  }
  return <div className="st-fields" ref={panel}>
    <h3 className="st-section-title">调班安排</h3>
    {groups.map((g, i) => {
      const status = preview.groups[i]
      const folded = g.key !== expanded && !!status.transfer && !status.error && !status.incomplete
      const schedules = g.whole && !folded && days.includes(g.from) ? [...new Set(selected.map(e => {
        const source = resolve(e, g.from)
        return source.issue || scheduledParts(source).map(spanLabel).join('、') || '全天排休'
      }))] : []
      const wholeText = schedules.length === 1 ? schedules[0] : '按员工原班次'
      return <section key={g.key} className={'set ' + (folded ? 'folded' : 'opened')} data-index={i} data-group-key={g.key} aria-label={'第 ' + (i + 1) + ' 组调班'}>
        {folded ? <div className="group-summary">
          <strong>{dateText(g.from)} <span>→</span> {dateText(g.to)}</strong>
          <span className="st-short-time" title={foldedTiming(g)}>{foldedTiming(g)}</span>
          <button type="button" className="st-link" data-do="expand" aria-expanded={false} onClick={() => toggleOpen(g.key)}>展开编辑</button>
        </div> : <>
          <div className="st-group-head">
            <div className="st-modes" role="radiogroup" aria-label="调班范围">
              {([true, false] as const).map(whole => <label key={String(whole)}>
                <input type="radio" data-k="mode" value={whole ? 'whole' : 'part'} name={fieldId + '-' + g.key}
                  checked={g.whole === whole} onChange={() => changeGroup(g.key, row => ({...row, whole}))}/>
                {whole ? '整班' : '指定时间'}
              </label>)}
            </div>
            <button type="button" className="st-remove" data-do="remove-set" title="移除这组调班" aria-label={'移除第 ' + (i + 1) + ' 组调班'} onClick={() => removeGroup(g.key)}>×</button>
          </div>
          <div className="st-directions-head" aria-hidden="true"><span/><span>日期</span><span>{g.whole ? '班次时间' : '起止时间'}</span></div>
          {direction(g, false, wholeText)}
          {direction(g, true, wholeText)}
          {!g.whole && <div className="st-add-band"><button type="button" className="st-link" data-do="add-band" onClick={() => {
            requestedFocus.current = '[data-group-key="' + g.key + '"] [data-band="' + g.bands.length + '"] input'
            changeGroup(g.key, old => ({...old, bands: [...old.bands, emptyBand()]}))
          }}>＋ 添加时段</button></div>}
          {status.error && <p className="st-error" role="alert">{status.error}</p>}
        </>}
      </section>
    })}
    <button type="button" className="st-link st-add-group" data-do="add-set" onClick={addGroup}>＋ 添加调班</button>
    {missingScope && <p className="st-error" role="alert">部分原员工未包含在当前文件，请重新选择适用范围。</p>}
    <div className="st-effect" data-role="transfer-effect" aria-live="polite">{ready && <>
      调出 {durationText(totalOut)} · 调入 {durationText(totalIn)}
      <strong>{totalOut === totalIn ? '计划工时不变' : '计划工时' + (totalIn > totalOut ? '增加 ' : '减少 ') + durationText(Math.abs(totalIn - totalOut))}</strong>
    </>}</div>
  </div>
}

/** 保存后的每组可分别撤销或重开编辑，兼容旧项目仅有一个时段的记录。 */
export function TransferRows({list, employees, edit, remove, copy, disabled}: {copy?: (r: ShiftTransfer) => void; disabled?: boolean; list: ShiftTransfer[]; employees: Employee[]; edit: (r: ShiftTransfer) => void; remove: (r: ShiftTransfer) => void}) {
  return list.length ? <ul className="st-rule-list">{list.map(r => {
    const bands = getTransferBands(r)
    return <li key={r.id}>
      <span><b>{r.members.map(m => employees.find(e => e.id === m.id)?.name || m.id).join('、')}</b><small>临时调班</small></span>
      <span>{r.from} {r.whole ? '整班' : timesText(bands, false)}<br/>调至 {r.to} {r.whole ? '整班' : timesText(bands, true)}</span>
      <span className={copy ? 'current-rule-actions' : undefined}>{copy && <button type="button" className="text" disabled={disabled} onClick={() => copy(r)}>复制</button>}<button type="button" className="text" disabled={disabled} onClick={() => edit(r)}>编辑</button><button type="button" className="text" disabled={disabled} onClick={() => remove(r)}>{copy ? '删除' : '撤销'}</button></span>
    </li>
  })}</ul> : null
}
