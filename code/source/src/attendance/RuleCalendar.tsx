import type { Rules } from '../domain/attendance-workbench/types'
import { monthDates } from '../domain/attendance-workbench/time'
import {
  isRestDate,
  setCalendarDate,
} from '../domain/attendance-workbench/calendar'
/** 编辑工作日与休息日安排。 */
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
        选中的星期为工作日，其他星期为休息日。
      </p>
      <div className="rule-workweek">
        {['一', '二', '三', '四', '五', '六', '日'].map(/* 逐日绑定每周休息日选项和星期编号。 */ (label, i) => {
          const n = (i + 1) % 7,
            work = !rules.restWeekdays.includes(n)
          return (
            <button
              type="button"
              key={n}
              className={work ? 'selected' : 'secondary'}
              aria-pressed={work}
              onClick={/* 点击时，通知调用方执行 onChange。 */ () =>
                onChange({
                  ...rules,
                  restWeekdays: work
                    ? [...rules.restWeekdays, n]
                    : rules.restWeekdays.filter(/* 保留满足“d不等于n”的记录。 */ (d) => d !== n),
                })
              }
            >
              周{label}
              <small>{work ? '工作' : '休息日'}</small>
            </button>
          )
        })}
      </div>
      <details className="rule-calendar-details">
        <summary>调整具体日期</summary>
        <p className="rule-help">
          点击日期调整当日安排，指定日期优先于每周安排。
        </p>
        <div className="rule-calendar-grid">
          {['一', '二', '三', '四', '五', '六', '日'].map(/* 按从周一到周日的顺序显示日历列名。 */ (t) => (
            <small key={t}>周{t}</small>
          ))}
          {Array.from({ length: first }, /* 按月初所处星期补齐空格，使日期与列名对齐。 */ (_, i) => (
            <span key={'blank' + i} />
          ))}
          {dates.map(/* 转换 dates 中的每一项，根据规则和日历覆盖判断是否休息，截取所需范围。 */ (date) => {
            const rest = isRestDate(date, rules),
              override =
                rules.workDates.includes(date) || rules.restDates.includes(date),
              label = rest ? (override ? '排休' : '休息日') : '工作'
            return (
              <button
                type="button"
                className={`${rest ? 'secondary' : 'selected'} ${override ? 'date-override' : ''}`}
                key={date}
                aria-label={`${date} ${label}`}
                onClick={/* 点击时，通知调用方执行 onChange。 */ () => onChange(setCalendarDate(rules, date, !rest))}
              >
                {date.slice(-2)}
                <small>{label}</small>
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
