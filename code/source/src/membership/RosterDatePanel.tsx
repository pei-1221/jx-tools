export function RosterDatePanel({ id, dates, days, change, close }: {
  id:string; dates:string[]; days:string[]; change:(dates:string[])=>void; close:()=>void
}) {
  if (!days.length) return null
  const first = days[0]
  const offset = (new Date(first+'T12:00:00Z').getUTCDay()+6)%7
  function finish() { close(); document.getElementById(id+'-trigger')?.focus() }
  return <section className="rule-date-panel" id={id} aria-label="指定日期日历" onKeyDown={e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish()}
  }}>
    <div className="cal-title"><strong>{first.slice(0,4)} 年 {Number(first.slice(5,7))} 月</strong><span>已选 {dates.length} 天</span></div>
    <div className="calendar-days">{Array.from('一二三四五六日',day=><span key={day}>{day}</span>)}
      {Array.from({length:offset},(_,i)=><i key={i} aria-hidden="true"/>)}
      {days.map(day=><button type="button" key={day} aria-label={day} aria-pressed={dates.includes(day)}
        onClick={()=>change(dates.includes(day)?dates.filter(d=>d!==day):[...dates,day].sort())}>{Number(day.slice(-2))}</button>)}</div>
    <div className="cal-foot"><button type="button" className="text" disabled={!dates.length} onClick={()=>change([])}>清空</button>
      <button type="button" className="text" onClick={finish}>完成选择</button></div>
  </section>
}
