import { PendingReviewIcon } from './ReviewIcon'
import { hours, showTime } from '../domain/attendance-workbench/time'
import {
  sessionStatusText,
  sessionSymbol,
} from '../domain/attendance-workbench/sessions'
import { statusTone } from '../domain/attendance-workbench/reports'
import type {
  AttendanceWorkspace,
  DayResult,
  SessionResult,
} from '../domain/attendance-workbench/types'

export function SessionBadge({
  session,
  workspace,
  markPending = false,
}: {
  session: SessionResult
  workspace: AttendanceWorkspace
  markPending?: boolean
}) {
  const showMarker = markPending && session.pending
  return (
    <span
      className={
        'session-badge ' +
        (statusTone(session.statuses) === 'normal' &&
        session.statuses.includes('外出')
          ? 'business'
          : statusTone(session.statuses)) +
        (showMarker ? ' pending-review-badge' : '')
      }
      title={sessionStatusText(session)}
    >
      {sessionSymbol(session, workspace.symbols, !showMarker)}
      {showMarker && <PendingReviewIcon />}
    </span>
  )
}

export function SessionCards({
  day,
  workspace,
  activeSession,
}: {
  day: DayResult
  workspace: AttendanceWorkspace
  activeSession?: number
}) {
  return (
    <div className="session-cards">
      {day.sessions.map((session, index) => (
        <section
          key={session.label}
          className={
            'session-card' +
            (activeSession === index ? ' selected-session' : '')
          }
          aria-label={session.label + '打卡核对'}
        >
          <div className="session-card-heading">
            <strong>
              {session.label} ·{' '}
              {session.scheduled.map((n) => showTime(n).slice(0, 5)).join('—')}
            </strong>
            <SessionBadge session={session} workspace={workspace} />
          </div>
          <div className="session-node-pair">
            {['上班节点', '下班节点'].map((label, i) => (
              <div key={label}>
                <span>{label}</span>
                <b>
                  {session.selected[i]
                    ? showTime(session.selected[i]!.seconds).replace(/:00$/, '')
                    : '—'}
                </b>
              </div>
            ))}
          </div>
          <p>
            {session.pending
              ? session.issues.join('；') + '，不强行配对。'
              : day.rest
                ? '按工作日历为休息，不自动计工时。'
                : `打卡确认 ${hours(session.workedSeconds)}h · 因公外出 ${hours(session.businessSeconds)}h · 休假 ${hours(session.leaveSeconds)}h`}
          </p>
          {!!session.partialStatuses.length && (
            <p>带 * 表示仅覆盖部分时段，具体时间见补充记录。</p>
          )}
        </section>
      ))}
      <div className="session-recognized-total">
        当日认可工作合计 <strong>{hours(day.recognizedSeconds)} h</strong>
      </div>
      {day.pending && (
        <p className="muted session-pending-caption">
          仅含已确认时长，当日汇总未完整。
        </p>
      )}
    </div>
  )
}
