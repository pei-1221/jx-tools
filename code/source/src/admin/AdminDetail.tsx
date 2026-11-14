import { reportPreviewRows } from './contracts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, downloadJson, errorText } from './api'
import { categories, modules, priorities, statuses } from './contracts'
import type { Priority, Status, Ticket, TicketDetail } from './contracts'
import { DataPreview } from '../DataPreview'
import { useDataTask } from '../workers/useDataTask'
import { saveDownload } from '../project-ui/file-downloads'

export function AdminDetail({
  id,
  csrf,
  onBack,
  onDirty,
}: {
  id: string
  csrf: string
  onBack: () => void
  onDirty: (dirty: boolean) => void
}) {
  const [detail, setDetail] = useState<TicketDetail>(),
    [status, setStatus] = useState<Status>('new'),
    [priority, setPriority] = useState<Priority>('normal'),
    [owner, setOwner] = useState(''),
    [tags, setTags] = useState(''),
    [reply, setReply] = useState(''),
    [note, setNote] = useState('')
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [sheet, setSheet] = useState(0),
    [tab, setTab] = useState<'problem' | 'report' | 'history'>('problem'),
    [deleteOpen, setDeleteOpen] = useState(false),
    [confirmation, setConfirmation] = useState('')
  const lock = useRef(false),
    { task, processing, cancel } = useDataTask()
  const dirty =
    !!detail &&
    (status !== detail.ticket.status ||
      priority !== detail.ticket.priority ||
      owner !== detail.ticket.owner ||
      tags !== detail.ticket.tags ||
      reply !== detail.ticket.reply ||
      !!note)
  useLayoutEffect(() => {
    onDirty(dirty || busy)
  }, [dirty, busy, onDirty])
  useEffect(() => {
    const controller = new AbortController()
    void api<TicketDetail>('admin/tickets/' + id, { signal: controller.signal })
      .then((d) => {
        setDetail(d)
        setStatus(d.ticket.status)
        setPriority(d.ticket.priority)
        setOwner(d.ticket.owner)
        setTags(d.ticket.tags)
        setReply(d.ticket.reply)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e))
      })
    return () => controller.abort()
  }, [id])
  async function save() {
    if (!detail || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const saved = await api<Ticket>('admin/tickets/' + id, {
        method: 'PATCH',
        csrf,
        body: {
          revision: detail.ticket.revision,
          status,
          priority,
          owner,
          tags,
          reply,
          note,
        },
      })
      setDetail({ ...detail, ticket: saved })
      setStatus(saved.status)
      setPriority(saved.priority)
      setOwner(saved.owner)
      setTags(saved.tags)
      setReply(saved.reply)
      setNote('')
      setMessage('处理结果已保存。')
      try {
        setDetail(await api('admin/tickets/' + id))
      } catch {
        setMessage('处理结果已保存；记录刷新失败，可重新读取。')
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function reload() {
    if (dirty && !window.confirm('重新读取将放弃未保存的处理草稿，是否继续？'))
      return
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const d = await api<TicketDetail>('admin/tickets/' + id)
      setDetail(d)
      setStatus(d.ticket.status)
      setPriority(d.ticket.priority)
      setOwner(d.ticket.owner)
      setTags(d.ticket.tags)
      setReply(d.ticket.reply)
      setNote('')
      setError('')
    } catch (e) {
      setError(errorText(e))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function exportData(reportOnly: boolean) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const data = await api<TicketDetail>('admin/tickets/' + id + '/export', {
        method: 'POST',
        csrf,
      })
      if (reportOnly && data.report) {
        const bytes = await task('exportTables', {
          tables: data.report.sheets.map((s) => ({
            name: s.name,
            rows: s.rows,
          })),
        })
        saveDownload(
          new Blob([Uint8Array.from(bytes)], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
          'JX反馈报表-' + id.slice(0, 8) + '.xlsx',
        )
      } else downloadJson(data, 'JX反馈-' + id + '.json')
    } catch (e) {
      setError(errorText(e))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function removeReport() {
    if (!detail || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await api('admin/tickets/' + id + '/report', {
        method: 'DELETE',
        csrf,
        body: { revision: detail.ticket.revision, confirm: confirmation },
      })
      setDetail(await api('admin/tickets/' + id))
      setDeleteOpen(false)
      setConfirmation('')
      setMessage('报表附件已删除，反馈和处理记录保留。')
    } catch (e) {
      setError(errorText(e))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  if (!detail)
    return (
      <section className="site-card">
        <button className="secondary" onClick={onBack}>
          ← 返回列表
        </button>
        <p role={error ? 'alert' : 'status'}>{error || '正在读取反馈…'}</p>
      </section>
    )
  const t = detail.ticket
  return (
    <>
      <div className="admin-section-heading">
        <button className="secondary" onClick={onBack}>
          ← 返回列表
        </button>
        <div className="button-row">
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void reload()}
          >
            重新读取
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void exportData(false)}
          >
            导出记录
          </button>
        </div>
      </div>
      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="admin-notice" role="status">
          {message}
        </p>
      )}
      <section className="site-card">
        <div className="admin-section-heading">
          <h2>{t.title}</h2>
          <span className={'admin-badge status-' + t.status}>
            {statuses[t.status]}
          </span>
        </div>
        <p className="admin-muted">
          {t.id} · {modules[t.module]} · {categories[t.category]}
          {t.demo ? ' · 本地演示数据' : ''}
        </p>
        <dl className="admin-meta">
          <div>
            <dt>提交时间</dt>
            <dd>{new Date(t.createdAt).toLocaleString('zh-CN')}</dd>
          </div>
          <div>
            <dt>版本 / 环境</dt>
            <dd>
              {t.version || '未填写'} / {t.environment || '未填写'}
            </dd>
          </div>
          <div>
            <dt>联系方式</dt>
            <dd>{t.contact || '未提供'}</dd>
          </div>
        </dl>
      </section>
      <div className="admin-detail-grid">
        <section className="site-card">
          <div className="admin-tabs" role="tablist" aria-label="反馈详情">
            {(
              [
                ['problem', '问题内容'],
                ['report', '报表数据'],
                ['history', '处理记录'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                className={tab === key ? 'selected' : 'secondary'}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'problem' && (
            <div className="admin-prose">
              {[
                ['问题描述', t.description],
                ['复现步骤', t.steps],
                ['预期结果', t.expected],
                ['实际结果', t.actual],
              ].map(([label, text]) => (
                <section key={label}>
                  <h3>{label}</h3>
                  <p>{text || '未填写'}</p>
                </section>
              ))}
            </div>
          )}
          {tab === 'report' &&
            (detail.report ? (
              <>
                <div className="admin-report-toolbar">
                  <strong>{detail.report.name}</strong>
                  <select
                    aria-label="后台工作表"
                    value={sheet}
                    onChange={(e) => setSheet(Number(e.target.value))}
                  >
                    {detail.report.sheets.map((s, i) => (
                      <option key={s.name} value={i}>
                        {s.name} · {Math.max(0, s.rows.length - 1)} 行
                      </option>
                    ))}
                  </select>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => void exportData(true)}
                  >
                    下载 XLSX
                  </button>
                </div>
                <p className="admin-muted">
                  用户主动提交的报表副本，后台不重算或修改原始数据。
                </p>
                <DataPreview
                  key={sheet}
                  rows={reportPreviewRows(
                    detail.report.sheets[sheet]?.rows ?? [],
                  )}
                  pageSize={20}
                />
                <details className="admin-delete">
                  <summary>附件管理</summary>
                  <button
                    className="secondary"
                    disabled={busy || dirty}
                    onClick={() => setDeleteOpen(!deleteOpen)}
                  >
                    删除报表附件
                  </button>
                  {deleteOpen && (
                    <div>
                      <p>
                        此操作不可撤销。仅删除服务端附件，保留反馈和处理记录。请输入完整反馈编号确认。
                      </p>
                      <input
                        aria-label="确认删除编号"
                        value={confirmation}
                        onChange={(e) => setConfirmation(e.target.value)}
                      />
                      <button
                        disabled={busy || confirmation !== id}
                        onClick={() => void removeReport()}
                      >
                        确认删除附件
                      </button>
                    </div>
                  )}
                </details>
              </>
            ) : (
              <p className="admin-empty">没有报表附件</p>
            ))}
          {tab === 'history' && (
            <div className="admin-timeline">
              <h3>内部记录</h3>
              {detail.notes.length ? (
                detail.notes.map((n) => (
                  <article key={n.id}>
                    <strong>{n.author}</strong>
                    <time>{new Date(n.at).toLocaleString('zh-CN')}</time>
                    <p>{n.text}</p>
                  </article>
                ))
              ) : (
                <p className="admin-muted">暂无内部记录</p>
              )}
              <h3>操作轨迹</h3>
              {detail.audit.map((a) => (
                <article key={a.id}>
                  <strong>{a.action}</strong>
                  <time>
                    {new Date(a.at).toLocaleString('zh-CN')} · {a.actor}
                  </time>
                </article>
              ))}
            </div>
          )}
        </section>
        <form
          className="site-card support-form admin-treatment"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <h2>处理与跟进</h2>
          <fieldset disabled={busy}>
            <div className="admin-form-grid">
              <label>
                状态
                <select
                  aria-label="状态"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as Status)}
                >
                  {Object.entries(statuses).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                优先级
                <select
                  aria-label="优先级"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                >
                  {Object.entries(priorities).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              负责人
              <input
                value={owner}
                maxLength={80}
                onChange={(e) => setOwner(e.target.value)}
              />
            </label>
            <label>
              标签
              <input
                value={tags}
                maxLength={200}
                onChange={(e) => setTags(e.target.value)}
                placeholder="例如：导入、年月识别"
              />
            </label>
            <label>
              用户可见答复
              <textarea
                aria-label="用户可见答复"
                rows={4}
                maxLength={6000}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
              />
            </label>
            <label>
              内部记录
              <textarea
                aria-label="内部记录"
                rows={3}
                maxLength={6000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <button disabled={!dirty}>
              {busy ? '保存中…' : '保存处理结果'}
            </button>
            <small className="admin-muted">
              答复保存后，用户可凭回执查询；不会自动发送邮件或消息。
            </small>
          </fieldset>
        </form>
      </div>
      {processing && (
        <p role="status">
          正在导出…{' '}
          <button className="secondary" onClick={cancel}>
            取消导出
          </button>
        </p>
      )}
    </>
  )
}
