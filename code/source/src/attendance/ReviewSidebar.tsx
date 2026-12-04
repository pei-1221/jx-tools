import { PunchSelectionDialog } from './PunchSelectionDialog'
import type { DayChange } from './save-receipt'
import { useState } from 'react'
import { SessionCards } from './SessionCards'
import { dayDisplayStatus } from './presentation'
import { RecordsPanel } from './RecordsPanel'
import { ReviewIcon } from './ReviewIcon'
import { showTime } from '../domain/attendance-workbench/time'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  DayResult,
} from '../domain/attendance-workbench/types'

/** 展示原始打卡、节点选择、补充记录和当日认可工时。 */
export function ReviewSidebar({
  source,
  results,
  selected,
  activeSession,
  workspace,
  month,
  busy,
  onChange,
  onSelect,
  onClean,
  receipt,
  onNext,
}: {
  source: AttendanceSource
  results: DayResult[]
  selected?: DayResult
  activeSession?: number
  workspace: AttendanceWorkspace
  month: string
  busy: boolean
  onChange: (w: AttendanceWorkspace) => Promise<void>
  onSelect: (day: DayResult) => void
  onClean: () => void
  receipt?: DayChange[]
  onNext?: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [punchEdit, setPunchEdit] = useState<{ employee: string; date: string; node: number } | null>(null)
  const pending = results.filter(/* 只列仍需人工核对的记录。 */ (d) => d.pending)
  /** 格式化打卡时间供核对展示。 */
  const stamp = (n: number) => showTime(n).replace(/:00$/, '')
  const selectedName = source.employees.find(
    /** 查找首个满足“标识等于选中项的员工”的记录。 */
    (e) => e.id === selected?.employee
  )?.name
  const otherRest = pending.find(/* 查找首个满足“d不等于选中项且休息”的记录。 */ (d) => d !== selected && d.rest)
  const otherMissing = pending.find(/* 查找首个满足“d不等于选中项且不满足“休息””的记录。 */ (d) => d !== selected && !d.rest)
  return (
    <aside className="review-sidebar">
      <div className="review-panel-title">
        <h2>当日打卡核对</h2>
        <span className="review-count">{pending.length}</span>
      </div>
      {selected && (
        <section className="review-selected-day">
          <div className="review-person">
            <strong>
              {selectedName} · {selected.date.slice(5).replace('-', '月')}日
            </strong>
            <span
              className={
                selected.pending ? 'review-tag warning' : 'review-tag success'
              }
              title={selected.issues.join('；')}
            >
              {selected.issues[0] || dayDisplayStatus(selected)}
            </span>
          </div>
          <h3>原始打卡</h3>
          <div className="review-original-punches">
            {selected.punches.some(/* 检查是否存在满足“不满足“manual””的记录。 */ (p) => !p.manual) ? (
              selected.punches
                .filter(/* 保留满足“不满足“manual””的记录。 */ (p) => !p.manual)
                .map(/* 展示当前核对记录关联的打卡来源。 */ (p) => (
                  <span
                    key={p.id}
                    className={
                      selected.unused.some(/* 检查是否存在满足“标识等于标识”的记录。 */ (u) => u.punch.id === p.id)
                        ? 'not-used'
                        : ''
                    }
                    title={`${p.cell} · ${p.raw}`}
                  >
                    {stamp(p.seconds)}
                    {p.manual ? ' 补' : ''}
                  </span>
                ))
            ) : (
              <span className="muted">当天没有打卡记录</span>
            )}
          </div>
          {selected.punches.some(/* 检查是否存在满足“manual”的记录。 */ (p) => p.manual) && (
            <p className="muted">
              人工补卡：
              {selected.punches
                .filter(/* 保留满足“manual”的记录。 */ (p) => p.manual)
                .map(/* 把实际打卡时刻格式化为核对侧栏中的时间文本。 */ (p) => stamp(p.seconds))
                .join('、')}
              （详见当天补充记录）
            </p>
          )}
          {!!selected.unused.length && (
            <details className="review-unused">
              <summary>
                {selected.unused.length} 条记录未采用 · 查看原因
              </summary>
              {selected.unused.map(/* 转换 unused 中的每一项，生成说明文字。 */ (u) => (
                <p key={u.punch.id}>
                  {stamp(u.punch.seconds)}：{u.reason}（{u.punch.cell}）
                </p>
              ))}
            </details>
          )}
          <SessionCards
            day={selected}
            workspace={workspace}
            activeSession={activeSession}
            busy={busy}
            onEditPunch={/* 响应 onEditPunch，更新punchEdit。 */ (node) => setPunchEdit({ employee: selected.employee, date: selected.date, node })}
          />
          {punchEdit && punchEdit.employee === selected.employee && punchEdit.date === selected.date && (
            <PunchSelectionDialog key={`${punchEdit.employee}|${punchEdit.date}|${punchEdit.node}`}
              source={source} workspace={workspace} day={selected} month={month} node={punchEdit.node}
              busy={busy} onChange={onChange} onClose={/* 窗口关闭后，更新punchEdit。 */ () => setPunchEdit(null)} />
          )}
          <p className="review-rule-caption">
            <ReviewIcon name="info" />
            {selected.datePunches ? '指定日期按各上班时段取卡，早退沿用原规则宽限。' : (selected.dayRules??workspace.rules).mode === 'four'
              ? `中午间隔 ${(selected.dayRules??workspace.rules).gapMinutes} 分钟；仅在 ${(selected.dayRules??workspace.rules).noonFrom}—${(selected.dayRules??workspace.rules).noonTo} 内取卡。`
              : '上班取窗口内最早卡，下班取最晚卡。'}
            {selected.rest ? '休息日有卡须人工审核。' : ''}
          </p>
          {selected.issues.length > 1 && (
            <details className="review-unused">
              <summary>查看全部核对问题</summary>
              {selected.issues.map(/* 转换 选中项的问题 中的每一项，生成说明文字。 */ (issue, i) => (
                <p key={i}>{issue}</p>
              ))}
            </details>
          )}
          <div className="review-day-actions">
            <button
              disabled={busy}
              onClick={/* 点击时，更新editing。 */ () => setEditing(!editing)}
              aria-expanded={editing}
            >
              补充记录
            </button>
            <button className="secondary" disabled={busy} onClick={onClean}>
              修正源数据
            </button>
          </div>
          {editing && (
            <RecordsPanel
              key={selected.employee + '|' + selected.date}
              workspace={workspace}
              source={source}
              month={month}
              employee={selected.employee}
              date={selected.date}
              busy={busy}
              onChange={onChange}
              receipt={(receipt ?? []).filter(
                /** 保留满足“员工等于选中项的员工且日期等于选中项的日期”的记录。 */
                (change) =>
                  change.employee === selected.employee &&
                  change.date === selected.date
              )}
              onNext={onNext}
            />
          )}
        </section>
      )}
      <div className="review-issue-shortcuts">
        {otherRest && (
          <button
            className="review-issue-shortcut"
            onClick={/* 点击时，通知调用方执行 onSelect。 */ () => onSelect(otherRest)}
          >
            <ReviewIcon name="alert" />
            <strong>休息日有打卡</strong>
            <span className="review-tag danger">待人工审核</span>
            <b>›</b>
          </button>
        )}
        {otherMissing && (
          <button
            className="review-issue-shortcut"
            onClick={/* 点击时，通知调用方执行 onSelect。 */ () => onSelect(otherMissing)}
          >
            <ReviewIcon name="alert" />
            <strong>缺卡或取卡异常</strong>
            <span className="review-tag danger">待核对</span>
            <b>›</b>
          </button>
        )}
        {!pending.length && (
          <p className="review-clear">
            <ReviewIcon name="check" />
            当前没有待核对事项
          </p>
        )}
        {!!pending.length && (
          <details className="review-other-issues">
            <summary>全部待核对记录 · {pending.length} 人日</summary>
            {pending.map(/* 转换 待处理 中的每一项，生成操作按钮。 */ (d) => (
              <button
                className="secondary"
                key={d.employee + d.date}
                onClick={/* 点击时，通知调用方执行 onSelect。 */ () => onSelect(d)}
              >
                {d.employee} · {d.date.slice(5)} · {d.issues[0]}
              </button>
            ))}
          </details>
        )}
      </div>
    </aside>
  )
}
