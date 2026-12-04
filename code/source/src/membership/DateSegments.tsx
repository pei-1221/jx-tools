import { seconds, showTime } from '../domain/attendance-workbench/time'
import type { RosterSegment } from '../domain/attendance-workbench/roster-segments'

export function defaultDepartureLimit(end: string) {
  return end ? showTime(Math.min(86399, seconds(end) + 15 * 60)).replace(/:00$/, '') : ''
}

export function DateSegments({ rows, grace, change }: {
  rows: RosterSegment[]
  grace?: number
  change: (rows: RosterSegment[]) => void
}) {
  function update(index: number, fields: Partial<RosterSegment>) {
    const previous = rows[index]
    const next = { ...previous, ...fields }
    if (next.kind === 'rest') delete next.until
    else if (!next.until || fields.end !== undefined && next.until === defaultDepartureLimit(previous.end)) {
      next.until = defaultDepartureLimit(next.end)
    }
    change(rows.map((row, i) => {
      if (i === index) return next
      if (i === index + 1 && fields.end !== undefined && row.start === previous.end) return { ...row, start: next.end }
      return row
    }))
  }
  const firstWork = rows.findIndex(row => row.kind === 'work')
  return <div className="date-slots">
    <div className="date-slot-grid" aria-hidden="true"><span>时段类型</span><span>开始时间</span><span>结束时间</span></div>
    {rows.map((row, index) => {
      const label = '时段 ' + (index + 1) + ' '
      return <div key={index}>
        <div className="date-slot-grid">
          <select aria-label={label + '类型'} value={row.kind} onChange={e => update(index, {kind: e.target.value as RosterSegment['kind']})}>
            <option value="work">上班</option><option value="rest">排休</option>
          </select>
          <input type="time" required aria-label={label + '开始时间'} value={row.start} step={row.start.length > 5 ? 1 : 60} onInput={e => update(index, {start: e.currentTarget.value})}/>
          <input type="time" required aria-label={label + '结束时间'} value={row.end} step={row.end.length > 5 ? 1 : 60} onInput={e => update(index, {end: e.currentTarget.value})}/>
          <button className="text" type="button" aria-label={'移除时段 ' + (index + 1)} disabled={rows.length === 1} onClick={() => change(rows.filter((_, i) => i !== index))}>×</button>
        </div>
        {row.kind === 'work' && <div className="date-slot-grid">
          <span>下班取卡范围</span>
          <input type="time" aria-label={label + '正常下班取卡起点'} readOnly value={row.end}/>
          <input type="time" required aria-label={label + '正常下班取卡终点'} min={row.end}
            step={(row.until?.length ?? 0) > 5 || row.end.length > 5 ? 1 : 60} value={row.until ?? ''} onInput={e => update(index, {until: e.currentTarget.value})}/>
        </div>}
        {index === firstWork && <p className="date-grace">{grace === undefined ? '沿用每位员工原规则的早退宽限，宽限内不标早退。' : '早退宽限沿用原规则（' + grace + ' 分钟），宽限内不标早退。'}</p>}
      </div>
    })}
    <button className="text date-add" type="button" onClick={() => change([...rows, {kind:'work',start:rows.at(-1)?.end ?? '',end:'',until:''}])}>＋ 添加时段</button>
  </div>
}
