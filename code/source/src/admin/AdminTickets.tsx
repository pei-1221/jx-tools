import { useEffect, useState } from 'react'
import { api, errorText } from './api'
import { categories, modules, priorities, statuses } from './contracts'
import type { Ticket } from './contracts'

export function AdminTickets({
  reports,
  onSelect,
}: {
  reports: boolean
  onSelect: (id: string) => void
}) {
  const [query, setQuery] = useState(() => ({
    q: '',
    module: reports ? 'attendance' : '',
    category: '',
    status: '',
    priority: '',
    from: '',
    to: '',
    report: reports ? 'yes' : '',
  }))
  const [active, setActive] = useState(new URLSearchParams(query).toString()),
    [page, setPage] = useState(1),
    [reload, setReload] = useState(0)
  const [data, setData] = useState<{
      rows: Ticket[]
      total: number
      page: number
      pageSize: number
    }>(),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void api<{ rows: Ticket[]; total: number; page: number; pageSize: number }>(
      'admin/tickets?' + active + '&page=' + page,
      { signal: controller.signal },
    )
      .then(setData)
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [active, page, reload])
  const field = (key: keyof typeof query, value: string) =>
    setQuery({ ...query, [key]: value })
  return (
    <section className="site-card admin-list">
      <form
        className="admin-filters"
        onSubmit={(e) => {
          e.preventDefault()
          setPage(1)
          setActive(
            new URLSearchParams({
              ...query,
              from: query.from
                ? new Date(query.from + 'T00:00:00').toISOString()
                : '',
              to: query.to
                ? new Date(query.to + 'T23:59:59.999').toISOString()
                : '',
            }).toString(),
          )
          setReload((n) => n + 1)
        }}
      >
        <label className="admin-search">
          搜索
          <input
            value={query.q}
            onChange={(e) => field('q', e.target.value)}
            maxLength={200}
            placeholder="标题、编号、内容、负责人"
          />
        </label>
        {(
          [
            ['module', '模块', modules],
            ['category', '类型', categories],
            ['status', '状态', statuses],
            ['priority', '优先级', priorities],
          ] as const
        ).map(([key, label, options]) => (
          <label key={key}>
            {label}
            <select
              value={query[key]}
              onChange={(e) => field(key, e.target.value)}
            >
              <option value="">全部</option>
              {Object.entries(options).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label>
          起始日期
          <input
            type="date"
            value={query.from}
            onChange={(e) => field('from', e.target.value)}
          />
        </label>
        <label>
          结束日期
          <input
            type="date"
            value={query.to}
            onChange={(e) => field('to', e.target.value)}
          />
        </label>
        {!reports && (
          <label>
            报表
            <select
              value={query.report}
              onChange={(e) => field('report', e.target.value)}
            >
              <option value="">全部</option>
              <option value="yes">含报表</option>
            </select>
          </label>
        )}
        <button disabled={loading}>{loading ? '读取中…' : '筛选'}</button>
      </form>
      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      <div className="admin-section-heading">
        <p>
          {reports ? '已提交报表' : '反馈记录'} · {data?.total ?? 0} 条
        </p>
        <button
          className="secondary"
          disabled={loading}
          onClick={() => setReload((n) => n + 1)}
        >
          刷新
        </button>
      </div>
      <div className="admin-table-scroll">
        <table>
          <thead>
            <tr>
              <th>反馈</th>
              <th>模块 / 类型</th>
              <th>状态</th>
              <th>优先级</th>
              <th>负责人</th>
              <th>提交时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {data?.rows.map((t) => (
              <tr key={t.id}>
                <td>
                  <strong>{t.title}</strong>
                  <small>
                    {t.id.slice(0, 8)}
                    {t.hasReport ? ' · 含报表' : ''}
                    {t.demo ? ' · 演示数据' : ''}
                  </small>
                </td>
                <td>
                  {modules[t.module]}
                  <small>{categories[t.category]}</small>
                </td>
                <td>
                  <span className={'admin-badge status-' + t.status}>
                    {statuses[t.status]}
                  </span>
                </td>
                <td>
                  <span className={'admin-priority priority-' + t.priority}>
                    {priorities[t.priority]}
                  </span>
                </td>
                <td>{t.owner || '未分配'}</td>
                <td>
                  <time>{new Date(t.createdAt).toLocaleString('zh-CN')}</time>
                </td>
                <td>
                  <button className="secondary" onClick={() => onSelect(t.id)}>
                    查看详情
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!loading && !data?.rows.length && (
        <p className="admin-empty">没有符合条件的记录</p>
      )}
      <div className="admin-pagination">
        <span>
          第 {page} / {Math.max(1, Math.ceil((data?.total ?? 0) / 20))} 页
        </span>
        <button
          className="secondary"
          disabled={loading || page === 1}
          onClick={() => setPage((p) => p - 1)}
        >
          上一页
        </button>
        <button
          className="secondary"
          disabled={loading || page * 20 >= (data?.total ?? 0)}
          onClick={() => setPage((p) => p + 1)}
        >
          下一页
        </button>
      </div>
    </section>
  )
}
