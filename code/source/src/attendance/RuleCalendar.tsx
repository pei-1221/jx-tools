import type { Rules } from '../domain/attendance-workbench/types'
import { monthDates } from '../domain/attendance-workbench/time'
import {
  isRestDate,
  setCalendarDate,
} from '../domain/attendance-workbench/calendar'
export function RuleCalendar({
  rules,
  month,
  onChange,
}: {
  rules: Rules
  month: string
  onChange: (rules: Rules) => void
}) {
  const dates = monthDates(month),
    first = (new Date(dates[0] + 'T00:00:00Z').getUTCDay() + 6) % 7
  return (
    <section className="card rule-card">
      <h2>
        <b className="rule-number">2</b>工作日历{' '}
        <small>{month.replace('-', '年')}月</small>
      </h2>
      <p className="rule-help">
        选中的星期为工作日，其他星期为休息日。节假日、调休按本单位安排调整。
      </p>
      <div className="rule-workweek">
        {['一', '二', '三', '四', '五', '六', '日'].map((label, i) => {
          const n = (i + 1) % 7,
            work = !rules.restWeekdays.includes(n)
          return (
            <button
              type="button"
              key={n}
              className={work ? 'selected' : 'secondary'}
              aria-pressed={work}
              onClick={() =>
                onChange({
                  ...rules,
                  restWeekdays: work
                    ? [...rules.restWeekdays, n]
                    : rules.restWeekdays.filter((d) => d !== n),
                })
              }
            >
              周{label}
              <small>{work ? '工作' : '休息'}</small>
            </button>
          )
        })}
      </div>
      <details className="rule-calendar-details">
        <summary>调整具体日期（节假日 / 调休）</summary>
        <p className="rule-help">
          点击日期切换工作 / 休息，具体日期优先于每周安排。
        </p>
        <div className="rule-calendar-grid">
          {['一', '二', '三', '四', '五', '六', '日'].map((t) => (
            <small key={t}>周{t}</small>
          ))}
          {Array.from({ length: first }, (_, i) => (
            <span key={'blank' + i} />
          ))}
          {dates.map((date) => {
            const rest = isRestDate(date, rules),
              override =
                rules.workDates.includes(date) || rules.restDates.includes(date)
            return (
              <button
                type="button"
                className={`${rest ? 'secondary' : 'selected'} ${override ? 'date-override' : ''}`}
                key={date}
                aria-label={`${date} ${rest ? '休息' : '工作'}`}
                onClick={() => onChange(setCalendarDate(rules, date, !rest))}
              >
                {date.slice(-2)}
                <small>{rest ? '休息' : '工作'}</small>
              </button>
            )
          })}
        </div>
        <p className="rule-help">
          不自动推断法定节假日；其他月份已设置的例外日期会保留。
        </p>
      </details>
    </section>
  )
}
