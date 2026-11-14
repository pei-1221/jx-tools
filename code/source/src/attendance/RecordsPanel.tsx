import { RecordTypeHelp } from './RecordTypeHelp'
import { attendanceConfirmation } from '../domain/attendance-workbench/attendance-confirmation'
import { SaveReceipt } from './SaveReceipt'
import type { DayChange } from './save-receipt'
import { useId, useRef, useState } from 'react'
import {
  absenceTypes,
  attendanceLabel,
} from '../domain/attendance-workbench/types'
import type {
  AttendanceWorkspace,
  AttendanceSource,
  Supplement,
  SupplementType,
} from '../domain/attendance-workbench/types'
import { scheduleChangeText } from '../domain/attendance-workbench/day-schedule'
import { isRestDate } from '../domain/attendance-workbench/calendar'
import {
  saveSupplement,
  removeSupplement,
} from '../domain/attendance-workbench/records'
export function RecordsPanel({
  workspace,
  source,
  month,
  employee,
  date,
  busy,
  onChange,
  receipt = [],
  onNext,
}: {
  workspace: AttendanceWorkspace
  source: AttendanceSource
  month: string
  employee: string
  date: string
  busy: boolean
  receipt?: DayChange[]
  onNext?: () => void
  onChange: (w: AttendanceWorkspace) => Promise<void>
}) {
  const typeId = useId()
  const blank = (): Supplement => ({
    id: crypto.randomUUID(),
    employee,
    date,
    type: '补卡',
    start: workspace.rules.points[0].scheduled,
    end: workspace.rules.points[0].scheduled,
    reason: '',
  })
  const [draft, setDraft] = useState<Supplement>(blank),
    [error, setError] = useState(''),
    [deleteReason, setDeleteReason] = useState(''),
    [pending, setPending] = useState(false),
    [message, setMessage] = useState(''),
    [lastNoteId, setLastNoteId] = useState(''),
    [preview, setPreview] = useState(false)
  const employees = source.employees
  const saveDraft = () => saveSupplement(workspace, draft.type === '确认出勤'
    ? attendanceConfirmation(source, month, workspace, employee, date, draft.reason, draft.id, draft)
    : { ...draft, confirmSchedule: true }, employees, month)
  const saving = useRef(false)
  async function apply(change: () => AttendanceWorkspace) {
    if (saving.current || busy) return
    saving.current = true
    setPending(true)
    setError('')
    setMessage('')
    try {
      const next = change()
      await onChange(next)
      setLastNoteId(
        next.supplements.some((note) => note.id === draft.id) ? draft.id : ''
      )
      setDraft(blank())
      setPreview(false)
      setDeleteReason('')
      setMessage('已保存，当前员工当日考勤及月度汇总已更新。')
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '保存失败，填写内容已保留。'
      )
    } finally {
      saving.current = false
      setPending(false)
    }
  }
  const set = (patch: Partial<Supplement>) => {
    setDraft({ ...draft, ...patch })
    setPreview(false)
    setMessage('')
    setError('')
  }
  const applicable = workspace.supplements.filter(
    (n) => n.employee === employee && n.date === date
  )
  return (
    <details className="records-panel" open>
      <summary>补充记录与休息日审核</summary>
      <p className="muted">
        {employee} · {date}
        。只补充经核实的事实，填写原因。因公外出按审核时段计入认可工作，私人外出请选择事假。确认休息按填写的班次范围生效。
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!preview) {
            try {
              saveDraft()
              setError('')
              setPreview(true)
            } catch (cause) { setError(cause instanceof Error ? cause.message : '请核对填写内容。') }
            return
          }
          void apply(() => saveDraft())
        }}
      >
        <fieldset disabled={busy || pending}>
          <div className="record-type-label-row">
            <label htmlFor={typeId}>类型</label>
            <RecordTypeHelp />
          </div>
          <label>
            <select
              id={typeId}
              aria-label="类型"
              value={draft.type}
              onChange={(e) => {
                const type = e.target.value as SupplementType
                set({
                  type,
                  start: type === '休息日确认' ? workspace.rules.points[0].scheduled : draft.start,
                  end:
                    type === '补卡'
                      ? draft.start
                      : type === '休息日确认'
                        ? workspace.rules.points[3].scheduled
                        : draft.end === draft.start
                          ? workspace.rules.points[3].scheduled
                          : draft.end,
                })
              }}
            >
              <optgroup label="实际出勤确认">
                <option value="确认出勤">确认出勤</option>
                <option value="休息日确认">确认休息</option>
              </optgroup>
              <optgroup label="考勤补充记录">
              {['补卡', ...absenceTypes, '加班'].map((type) => (
                <option key={type} value={type}>
                  {attendanceLabel(type)}
                </option>
              ))}
              </optgroup>
            </select>
          </label>
          <div className="configuration-row">
            <label>
              {draft.type === '补卡' ? '补卡时间' : '开始时间'}
              <input
                type="time"
                step="1"
                required
                value={draft.start}
                onChange={(e) =>
                  set({
                    start: e.target.value,
                    ...(draft.type === '补卡' ? { end: e.target.value } : {}),
                  })
                }
              />
            </label>
            {draft.type !== '补卡' && (
              <label>
                结束时间
                <input
                  type="time"
                  step="1"
                  required
                  value={draft.end}
                  onChange={(e) => set({ end: e.target.value })}
                />
              </label>
            )}
          </div>
          <label>
            核实依据／原因
            <textarea
              aria-label="核实依据／原因"
              required
              value={draft.reason}
              onChange={(e) => set({ reason: e.target.value })}
              placeholder="填写核实依据，记录会随项目保存"
            />
          </label>
          {preview && <div className="record-adjustment-preview">
            <strong>{attendanceLabel(draft.type)}{` · ${draft.start}—${draft.end}`}</strong>
            <p>{scheduleChangeText(workspace, isRestDate(date, workspace.rules), { ...draft, confirmSchedule: true })}</p>
          </div>}
          <div className="button-row">
            <button type="submit">
              {pending ? '正在保存并更新…' : preview ? '确认保存并更新考勤' : '预览调整'}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setDraft(blank())
                setPreview(false)
                setError('')
                setMessage('')
              }}
            >
              清空
            </button>
          </div>
        </fieldset>
      </form>
      {pending && <p role="status">正在保存并更新当前员工的考勤，请稍候…</p>}
      {!!message && (
        <SaveReceipt
          changes={receipt}
          onNext={onNext}
          onEdit={
            workspace.supplements.some((note) => note.id === lastNoteId)
              ? () => {
                  setDraft(
                    workspace.supplements.find(
                      (note) => note.id === lastNoteId
                    )!
                  )
                  setMessage('')
                  setError('')
                }
              : undefined
          }
        />
      )}
      {message && (
        <p role="status" className="record-save-success">
          {message}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!!applicable.length && (
        <>
          <h3>当天补充记录</h3>
          {applicable.map((n) => (
            <div className="record-item" key={n.id}>
              <strong>
                {attendanceLabel(n.type)}{` · ${n.start}${n.type !== '补卡' ? '—' + n.end : ''}`}
              </strong>
              <p>{n.reason}</p>
              <div className="button-row">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || pending}
                  onClick={() => {
                    setDraft(n)
                    setPreview(false)
                    setMessage('')
                    setError('')
                  }}
                >
                  修改
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || pending}
                  onClick={() => {
                    void apply(() =>
                      removeSupplement(workspace, n.id, deleteReason)
                    )
                  }}
                >
                  删除
                </button>
              </div>
            </div>
          ))}
          <label>
            删除原因
            <input
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
            />
          </label>
        </>
      )}
      <small className="muted">
        保存后自动更新考勤，无需离开当前页面。加班只列登记范围内有起止打卡依据的班次外时长。因公外出与打卡不重复累计，休假分类单列，旷工不计认可工作；不计算薪资。
      </small>
    </details>
  )
}
