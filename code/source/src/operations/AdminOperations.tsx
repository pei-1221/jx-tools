import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorText } from '../admin/api'
import { operationNames, operationModules } from './contracts'
import type { UsageReport, Settings, Incident } from './contracts'
import './operations.css'

export function AdminUsage() {
  const [days, setDays] = useState(7),
    [module, setModule] = useState(''),
    [data, setData] = useState<UsageReport>(),
    [error, setError] = useState(''),
    [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const c = new AbortController()
    setError('')
    setData(undefined)
    void api<UsageReport>('admin/usage?days=' + days, { signal: c.signal })
      .then(setData)
      .catch((e) => {
        if (!c.signal.aborted) setError(errorText(e))
      })
    return () => c.abort()
  }, [days, refresh])
  const rows = data?.rows.filter((r) => !module || r.module === module)
  return (
    <section className="site-card">
      <div className="operations-filters">
        <label>
          时间{' '}
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={7}>近7天</option>
            <option value={30}>近30天</option>
            <option value={90}>近90天</option>
          </select>
        </label>
        <label>
          模块{' '}
          <select value={module} onChange={(e) => setModule(e.target.value)}>
            <option value="">全部模块</option>
            {Object.entries(operationModules).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <button className="secondary" onClick={() => setRefresh((n) => n + 1)}>
          刷新
        </button>
      </div>
      <p className="admin-muted">
        仅包含明确同意统计的操作次数，不代表全部用户或独立人数。时间按 UTC
        日汇总；取消不算失败。下载成功表示已发起浏览器下载。
      </p>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">读取中…</p>}
      <div className="admin-table-scroll">
        <table>
          <thead>
            <tr>
              <th>模块</th>
              <th>操作</th>
              <th>成功</th>
              <th>失败</th>
              <th>取消</th>
              <th>成功率</th>
              <th>平均耗时</th>
              <th>最长耗时</th>
              <th>版本</th>
            </tr>
          </thead>
          <tbody>
            {rows?.map((r) => (
              <tr key={[r.module, r.operation, r.version].join(':')}>
                <td>
                  {operationModules[
                    r.module as keyof typeof operationModules
                  ] ?? r.module}
                </td>
                <td>
                  {operationNames[r.operation as keyof typeof operationNames] ??
                    r.operation}
                </td>
                <td>{r.success}</td>
                <td>{r.failure}</td>
                <td>{r.cancelled}</td>
                <td>
                  {r.success + r.failure
                    ? ((100 * r.success) / (r.success + r.failure)).toFixed(1) +
                      '%'
                    : '—'}
                </td>
                <td>
                  {Math.round(
                    r.durationMs / (r.success + r.failure + r.cancelled),
                  )}{' '}
                  ms
                </td>
                <td>{r.maxMs} ms</td>
                <td>{r.version}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows?.length === 0 && <p className="admin-empty">尚未收到授权统计</p>}
      {data && (
        <details>
          <summary>每日操作总量（全部模块）</summary>
          <div className="admin-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>日期 UTC</th>
                  <th>次数</th>
                </tr>
              </thead>
              <tbody>
                {data.trend.map((r) => (
                  <tr key={r.date}>
                    <td>{r.date}</td>
                    <td>{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  )
}
function IncidentEditor({
  row,
  csrf,
  onSaved,
  onDirty,
}: {
  row: Incident
  csrf: string
  onSaved: (row: Incident) => void
  onDirty: (id: string, dirty: boolean) => void
}) {
  const [status, setStatus] = useState(row.status),
    [note, setNote] = useState(row.note),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  useEffect(() => {
    onDirty(row.id, status !== row.status || note !== row.note)
    return () => onDirty(row.id, false)
  }, [row.id, row.status, row.note, status, note, onDirty])
  async function save() {
    setBusy(true)
    setError('')
    try {
      const updated = await api<Incident>(
        'admin/incidents/' + encodeURIComponent(row.id),
        {
          method: 'PATCH',
          csrf,
          body: { revision: row.revision, status, note },
        },
      )
      onSaved(updated)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="operations-incident">
      <h3>
        {operationModules[row.module as keyof typeof operationModules]} ·{' '}
        {operationNames[row.operation as keyof typeof operationNames]} ·{' '}
        {row.version}
      </h3>
      <p>
        {row.count} 次失败 · 最近 {new Date(row.lastAt).toLocaleString('zh-CN')}
      </p>
      <label>
        处理状态{' '}
        <select
          disabled={busy}
          value={status}
          onChange={(e) => setStatus(e.target.value as Incident['status'])}
        >
          <option value="open">待核实</option>
          <option value="investigating">处理中</option>
          <option value="resolved">已解决</option>
        </select>
      </label>
      <label>
        处理记录
        <textarea
          disabled={busy}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="button-row">
        <button disabled={busy} onClick={() => void save()}>
          保存处理
        </button>
      </div>
    </article>
  )
}
export function AdminIncidents({
  csrf,
  onDirty,
}: {
  csrf: string
  onDirty: (dirty: boolean) => void
}) {
  const [rows, setRows] = useState<Incident[]>(),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0)
  const drafts = useRef(new Set<string>())
  const markDirty = useCallback(
    (id: string, dirty: boolean) => {
      if (dirty) drafts.current.add(id)
      else drafts.current.delete(id)
      onDirty(drafts.current.size > 0)
    },
    [onDirty],
  )
  useEffect(() => {
    const c = new AbortController()
    void api<{ rows: Incident[] }>('admin/incidents', { signal: c.signal })
      .then((r) => setRows(r.rows))
      .catch((e) => {
        if (!c.signal.aborted) setError(errorText(e))
      })
    return () => c.abort()
  }, [revision])
  return (
    <section className="site-card">
      <p className="admin-muted">
        按模块、操作和版本合并失败。无报表内容和原始错误文本；需结合用户反馈核实。再次发生会重新打开已解决记录。
      </p>
      <button
        className="secondary"
        onClick={() => {
          if (
            !drafts.current.size ||
            window.confirm('刷新会放弃本页未保存草稿，是否继续？')
          ) {
            setRows(undefined)
            setError('')
            setRevision((n) => n + 1)
          }
        }}
      >
        刷新记录
      </button>
      {error && <p role="alert">{error}</p>}
      {!rows && !error && <p role="status">读取中…</p>}
      {rows?.map((r) => (
        <IncidentEditor
          key={r.id + ':' + r.revision}
          row={r}
          csrf={csrf}
          onDirty={markDirty}
          onSaved={(updated) =>
            setRows((previous) =>
              previous?.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            )
          }
        />
      ))}
      {rows?.length === 0 && <p className="admin-empty">暂无上报异常</p>}
    </section>
  )
}
export function AdminSettings({
  csrf,
  onDirty,
}: {
  csrf: string
  onDirty: (dirty: boolean) => void
}) {
  const [value, setValue] = useState<Settings>(),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false)
  const [baseline, setBaseline] = useState('')
  useEffect(() => {
    onDirty(!!value && JSON.stringify(value) !== baseline)
    return () => onDirty(false)
  }, [value, baseline, onDirty])
  useEffect(() => {
    const c = new AbortController()
    void api<Settings>('admin/operations', { signal: c.signal })
      .then((v) => {
        setValue(v)
        setBaseline(JSON.stringify(v))
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorText(e))
      })
    return () => c.abort()
  }, [])
  async function save() {
    if (!value) return
    setBusy(true)
    setSaved(false)
    setError('')
    try {
      const next = await api<Settings>('admin/operations', {
        method: 'PATCH',
        csrf,
        body: value,
      })
      setValue(next)
      setBaseline(JSON.stringify(next))
      setSaved(true)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function reload() {
    if (
      value &&
      JSON.stringify(value) !== baseline &&
      !window.confirm('重新读取会放弃未保存的设置草稿，是否继续？')
    )
      return
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      const next = await api<Settings>('admin/operations')
      setValue(next)
      setBaseline(JSON.stringify(next))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="site-card operations-settings">
      <h3>公告与服务开关</h3>
      <p className="admin-muted">
        仅控制在线服务。本地导入、计算、导出和已保存项目不受影响。代码发布与回退使用经测试的部署包。
      </p>
      {error && <p role="alert">{error}</p>}
      <button
        className="secondary"
        disabled={busy}
        onClick={() => void reload()}
      >
        重新读取设置
      </button>
      {value && (
        <>
          <label>
            站点公告
            <textarea
              disabled={busy}
              value={value.notice}
              maxLength={500}
              onChange={(e) => {
                setValue({ ...value, notice: e.target.value })
                setSaved(false)
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={value.feedbackEnabled}
              onChange={(e) => {
                setValue({ ...value, feedbackEnabled: e.target.checked })
                setSaved(false)
              }}
            />
            允许提交反馈
          </label>
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={value.telemetryEnabled}
              onChange={(e) => {
                setValue({ ...value, telemetryEnabled: e.target.checked })
                setSaved(false)
              }}
            />
            接收经用户同意的统计
          </label>
          <button disabled={busy} onClick={() => void save()}>
            保存设置
          </button>
          {saved && <p role="status">已保存</p>}
        </>
      )}
    </section>
  )
}
