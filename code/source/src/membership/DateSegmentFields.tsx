import { departureLimit, type DateSegment } from '../domain/attendance-workbench/date-segments'

export function DateSegmentFields({rows, grace, change}: {rows: DateSegment[]; grace?: number; change: (rows: DateSegment[]) => void}) {
  function update(index: number, patch: Partial<DateSegment>) {
    const old = rows[index], next = {...old, ...patch}
    if (next.kind === 'rest') delete next.until
    else if (!next.until || (patch.end !== undefined && next.until === departureLimit(old.end))) next.until = departureLimit(next.end)
    change(rows.map((row,i) => i === index ? next :
      i === index + 1 && patch.end !== undefined && row.start === old.end ? {...row, start: next.end} : row))
  }
  const firstWork = rows.findIndex(row => row.kind === 'work')
  return <div className="date-slots">
    <div className="date-slot-grid" aria-hidden="true"><span>时段类型</span><span>开始时间</span><span>结束时间</span></div>
    {rows.map((row,i) => {
      const label = '时段 ' + (i+1) + ' '
      return <div key={i}><div className="date-slot-grid">
        <select aria-label={label+'类型'} value={row.kind} onChange={e => update(i,{kind:e.target.value as DateSegment['kind']})}><option value="work">上班</option><option value="rest">排休</option></select>
        {(['start','end'] as const).map(field => <input key={field} type="time" required aria-label={label+(field==='start'?'开始时间':'结束时间')} value={row[field]} step={row[field].length>5?1:60} onInput={e=>update(i,{[field]:e.currentTarget.value})}/>)}
        <button className="text" type="button" aria-label={'移除时段 '+(i+1)} disabled={rows.length===1} onClick={()=>change(rows.filter((_,n)=>n!==i))}>×</button>
      </div>{row.kind==='work' && <div className="date-slot-grid">
        <span>下班取卡范围</span><input type="time" aria-label={label+'正常下班取卡起点'} readOnly value={row.end}/>
        <input type="time" required aria-label={label+'正常下班取卡终点'} min={row.end} step={Math.max(row.end.length,row.until?.length??0)>5?1:60} value={row.until??''} onInput={e=>update(i,{until:e.currentTarget.value})}/>
      </div>}{i===firstWork && <p className="date-grace">{grace===undefined?'沿用每位员工原规则的早退宽限，宽限内不标早退。':'早退宽限沿用原规则（'+grace+' 分钟），宽限内不标早退。'}</p>}</div>
    })}
    <button className="text date-add" type="button" onClick={()=>change([...rows,{kind:'work',start:rows.at(-1)?.end??'',end:'',until:''}])}>＋ 添加时段</button>
  </div>
}
