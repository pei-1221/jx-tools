import type { Rules } from '../domain/attendance-workbench/types'
import { seconds, hours, showTime, length } from '../domain/attendance-workbench/time'
import { workSegments } from '../domain/attendance-workbench/day-schedule'
export function RuleTime({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  let invalid = false
  try {
    seconds(value)
  } catch {
    invalid = true
  }
  return (
    <label>
      {label}
      <input
        type="time"
        step={value.split(':').length === 3 ? 1 : 60}
        aria-invalid={invalid}
        value={
          invalid
            ? ''
            : showTime(seconds(value)).slice(
                0,
                value.split(':').length === 3 ? 8 : 5
              )
        }
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
export function RuleSchedule({
  rules: r,
  onChange,
}: {
  rules: Rules
  onChange: (rules: Rules) => void
}) {
  const point = (
    index: number,
    field: 'scheduled' | 'from' | 'to',
    value: string
  ) =>
    onChange({
      ...r,
      points: r.points.map((p, i) =>
        i === index ? { ...p, [field]: value } : p
      ) as Rules['points'],
    })
  const duration = (a: number, b: number) => {
    try {
      return (
        hours(r.mode === 'two' ? length(workSegments(r)) : seconds(r.points[b].scheduled) - seconds(r.points[a].scheduled)) +
        ' 小时'
      )
    } catch {
      return '请检查时间'
    }
  }
  return (
    <section className="card rule-card">
      <div className="rule-section-heading">
        <h2>
          <b className="rule-number">1</b>班次与时间
        </h2>
        <div className="rule-mode">
          {(['four', 'two'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={r.mode === mode ? 'selected' : 'secondary'}
              aria-pressed={r.mode === mode}
              onClick={() => onChange({ ...r, mode })}
            >
              {mode === 'four' ? '四次打卡' : '两次打卡'}
            </button>
          ))}
        </div>
      </div>
      <div
        className={'rule-shifts ' + (r.mode === 'two' ? 'single-shift' : '')}
      >
        {(r.mode === 'four'
          ? [
              [0, 1],
              [2, 3],
            ]
          : [[0, 3]]
        ).map(([a, b], i) => (
          <div className="rule-shift" key={a}>
            <h3>
              {r.mode === 'two' ? '全天' : i === 0 ? '上午' : '下午'}
              <small>{duration(a, b)}</small>
            </h3>
            <div className={'rule-field-grid' + (r.mode === 'two' ? ' rule-two-times' : '')}>
              <RuleTime
                label={
                  r.mode === 'two'
                    ? '上班时间'
                    : i === 0
                      ? '上午上班'
                      : '下午上班'
                }
                value={r.points[a].scheduled}
                onChange={(v) => point(a, 'scheduled', v)}
              />
              <RuleTime
                label={
                  r.mode === 'two'
                    ? '下班时间'
                    : i === 0
                      ? '上午下班'
                      : '下午下班'
                }
                value={r.points[b].scheduled}
                onChange={(v) => point(b, 'scheduled', v)}
              />
              {r.mode === 'two' && <div className="rule-lunch">
                <label className="rule-lunch-switch">
                  <input type="checkbox" role="switch" checked={!!r.lunch?.enabled}
                    onChange={(e) => onChange({ ...r, lunch: {
                      start: r.lunch?.start ?? '12:00', end: r.lunch?.end ?? '14:00', enabled: e.target.checked,
                    } })} />
                  工时不计午休
                </label>
                {r.lunch?.enabled && <div className="rule-field-grid">
                  <RuleTime label="午休开始" value={r.lunch.start}
                    onChange={(start) => onChange({ ...r, lunch: { ...r.lunch!, start } })} />
                  <RuleTime label="午休结束" value={r.lunch.end}
                    onChange={(end) => onChange({ ...r, lunch: { ...r.lunch!, end } })} />
                </div>}
              </div>}
            </div>
            {r.mode === 'two' && r.lunch?.enabled && <div className="rule-duty-summary">
              <span>上午 {r.points[0].scheduled}—{r.lunch.start}</span>
              <span>午休 {r.lunch.start}—{r.lunch.end}</span>
              <span>下午 {r.lunch.end}—{r.points[3].scheduled}</span>
            </div>}
          </div>
        ))}
      </div>
      {!(r.mode === 'two' && r.lunch?.enabled) && <p className="rule-help">
        时间使用24小时制。只计算班次范围内工时；
        {r.mode === 'four'
          ? `${r.points[1].scheduled}—${r.points[2].scheduled}为午休，不自动计工时。`
          : '一个完整班次，不拆分虚构的上下午工时。'}
      </p>}
    </section>
  )
}
