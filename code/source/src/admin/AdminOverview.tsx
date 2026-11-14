import { useEffect, useState } from 'react'
import { api, errorText } from './api'
import { categories, modules } from './contracts'
import type { Dashboard } from './contracts'

export function AdminOverview({
  onOpen,
}: {
  onOpen: (view: 'tickets' | 'reports') => void
}) {
  const [data, setData] = useState<Dashboard>(),
    [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void api<Dashboard>('admin/dashboard', { signal: controller.signal })
      .then(setData)
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e))
      })
    return () => controller.abort()
  }, [])
  if (error)
    return (
      <p role="alert" className="admin-error">
        {error}
      </p>
    )
  if (!data) return <p role="status">正在读取概览…</p>
  return (
    <>
      {data.demo > 0 && (
        <p className="admin-notice">
          当前统计包含 {data.demo} 条合成演示反馈，不代表真实上线数据。
        </p>
      )}
      <div className="admin-metrics">
        {[
          ['反馈总量', data.total],
          ['待跟进', data.open],
          ['紧急未结', data.urgent],
          ['已解决', data.resolved],
          ['附报表反馈', data.withReport],
          ['近7天新增', data.recent],
        ].map(([label, value]) => (
          <div className="site-card" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="admin-overview-grid">
        <section className="site-card">
          <div className="admin-section-heading">
            <h2>待办入口</h2>
          </div>
          <button className="admin-shortcut" onClick={() => onOpen('tickets')}>
            <span>
              <strong>反馈与使用困难</strong>
              <small>查看问题、安排跟进、发布答复</small>
            </span>
            <span>→</span>
          </button>
          <button className="admin-shortcut" onClick={() => onOpen('reports')}>
            <span>
              <strong>已提交的考勤数据</strong>
              <small>查看用户主动提供的报表及来源反馈</small>
            </span>
            <span>→</span>
          </button>
          <p className="admin-muted">
            这里统计收到的反馈，不代表网站访问人数或全部考勤使用量。
          </p>
        </section>
        <section className="site-card">
          <h2>问题分布</h2>
          {data.byCategory.length ? (
            data.byCategory.map((item) => (
              <div className="admin-bar" key={item.key}>
                <span>
                  {categories[item.key as keyof typeof categories] ?? item.key}
                </span>
                <meter
                  min={0}
                  max={Math.max(1, data.total)}
                  value={item.count}
                />
                <strong>{item.count}</strong>
              </div>
            ))
          ) : (
            <p className="admin-empty">尚未收到反馈</p>
          )}
        </section>
        <section className="site-card">
          <h2>涉及模块</h2>
          {data.byModule.length ? (
            data.byModule.map((item) => (
              <div className="admin-bar" key={item.key}>
                <span>
                  {modules[item.key as keyof typeof modules] ?? item.key}
                </span>
                <meter
                  min={0}
                  max={Math.max(1, data.total)}
                  value={item.count}
                />
                <strong>{item.count}</strong>
              </div>
            ))
          ) : (
            <p className="admin-empty">暂无数据</p>
          )}
        </section>
        <section className="site-card">
          <h2>近14天提交记录</h2>
          {data.trend.length ? (
            <div className="admin-trend">
              {data.trend.map((item) => (
                <div key={item.date}>
                  <time>{item.date.slice(5)}</time>
                  <meter
                    min={0}
                    max={Math.max(...data.trend.map((d) => d.count), 1)}
                    value={item.count}
                  />
                  <span>{item.count} 条</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="admin-empty">暂无提交</p>
          )}
        </section>
      </div>
    </>
  )
}
