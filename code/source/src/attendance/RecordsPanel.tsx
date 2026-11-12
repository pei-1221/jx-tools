import { SaveReceipt } from './SaveReceipt'
import type { DayChange } from './save-receipt'
import { useRef, useState } from 'react'
import {
  absenceTypes,
  attendanceLabel,
} from '../domain/attendance-workbench/types'
import type {
  AttendanceWorkspace,
  Employee,
  Supplement,
  SupplementType,
} from '../domain/attendance-workbench/types'
import {
  saveSupplement,
  removeSupplement,
} from '../domain/attendance-workbench/records'
export function RecordsPanel({
  workspace,
  employees,
  month,
  employee,
  date,
  busy,
  onChange,
  receipt = [],
  onNext,
}: {
  workspace: AttendanceWorkspace
  employees: Employee[]
  month: string
  employee: string
  date: string
  busy: boolean
  receipt?: DayChange[]
  onNext?: () => void
  onChange: (w: AttendanceWorkspace) => Promise<void>
}) {
  const blank = (): Supplement => ({
    id: crypto.randomUUID(),
    employee,
    date,
    type: '补卡',
    start: '09:00',
    end: '09:00',
    reason: '',
  })
  const [draft, setDraft] = useState<Supplement>(blank),
    [error, setError] = useState(''),
    [deleteReason, setDeleteReason] = useState(''),
    [pending, setPending] = useState(false),
    [message, setMessage] = useState(''),
    [lastNoteId, setLastNoteId] = useState('')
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
        。只补充经核实的事实，填写原因。因公外出按审核时段计入认可工作，私人外出请选择事假。休息日确认不自动增加工时。
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void apply(() => saveSupplement(workspace, draft, employees, month))
        }}
      >
        <fieldset disabled={busy || pending}>
          <label>
            类型
            <select
              aria-label="类型"
              value={draft.type}
              onChange={(e) => {
                const type = e.target.value as SupplementType
                set({
                  type,
                  start: type === '休息日确认' ? '00:00' : draft.start,
                  end:
                    type === '补卡'
                      ? draft.start
                      : type === '休息日确认'
                        ? '23:59:59'
                        : draft.end === draft.start
                          ? '18:00'
                          : draft.end,
                })
              }}
            >
              {['补卡', ...absenceTypes, '加班', '休息日确认'].map((type) => (
                <option key={type} value={type}>
                  {attendanceLabel(type)}
                </option>
              ))}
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
          <div className="button-row">
            <button type="submit">
              {pending
                ? '正在保存并更新…'
                : workspace.supplements.some((n) => n.id === draft.id)
                  ? '保存修改并更新考勤'
                  : '保存并更新考勤'}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setDraft(blank())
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
                {attendanceLabel(n.type)} · {n.start}
                {n.type !== '补卡' ? '—' + n.end : ''}
              </strong>
              <p>{n.reason}</p>
              <div className="button-row">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || pending}
                  onClick={() => {
                    setDraft(n)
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
