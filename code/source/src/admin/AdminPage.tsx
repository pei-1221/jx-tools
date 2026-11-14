import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, errorText } from './api'
import { AdminOverview } from './AdminOverview'
import { AdminTickets } from './AdminTickets'
import { AdminDetail } from './AdminDetail'
import {
  AdminUsage,
  AdminIncidents,
  AdminSettings,
} from '../operations/AdminOperations'
import type { Audit } from './contracts'
import './admin.css'

const views = {
  overview: '概览',
  tickets: '反馈与困难',
  reports: '考勤数据',
  usage: '模块使用',
  incidents: '异常跟踪',
  operations: '公告与开关',
  audit: '操作审计',
  system: '服务与维护',
} as const
type View = keyof typeof views
type Session = { user: string; csrf: string }

function AdminAudit() {
  const [rows, setRows] = useState<Audit[]>(),
    [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void api<{ rows: Audit[] }>('admin/audit', { signal: controller.signal })
      .then((data) => setRows(data.rows))
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e))
      })
    return () => controller.abort()
  }, [])
  return (
    <section className="site-card">
      <h2>最近 100 条操作</h2>
      {error && (
        <p role="alert" className="admin-error">
          {error}
        </p>
      )}
      <div className="admin-table-scroll">
        <table>
          <thead>
            <tr>
              <th>时间</th>
              <th>操作人</th>
              <th>操作</th>
              <th>反馈编号 / 变更</th>
            </tr>
          </thead>
          <tbody>
            {rows?.map((row) => (
              <tr key={row.id}>
                <td>{new Date(row.at).toLocaleString('zh-CN')}</td>
                <td>{row.actor}</td>
                <td>{row.action}</td>
                <td>
                  <code>{row.ticket || '—'}</code>
                  {row.detail && (
                    <details>
                      <summary>详情</summary>
                      <pre>{row.detail}</pre>
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows && !error && <p role="status">正在读取…</p>}
      {rows?.length === 0 && <p className="admin-empty">暂无记录</p>}
    </section>
  )
}

function AdminSystem({ csrf }: { csrf: string }) {
  const [maintenance, setMaintenance] = useState(''),
    [maintaining, setMaintaining] = useState(false)
  async function cleanup() {
    setMaintaining(true)
    setMaintenance('')
    try {
      const result = await api<{ deleted: number; more: boolean }>(
        'admin/maintenance',
        { method: 'POST', csrf },
      )
      setMaintenance(
        `已清理 ${result.deleted} 条过期运行记录。${result.more ? '仍有待清理记录，可继续执行。' : ''}`,
      )
    } catch (e) {
      setMaintenance(errorText(e))
    } finally {
      setMaintaining(false)
    }
  }
  const [data, setData] = useState<{
      version: string
      origin: string
      storage: string
      scope: string
    }>(),
    [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void api<{
      version: string
      origin: string
      storage: string
      scope: string
    }>('admin/system', { signal: controller.signal })
      .then(setData)
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e))
      })
    return () => controller.abort()
  }, [])
  return (
    <div className="admin-overview-grid">
      <section className="site-card">
        <h2>当前服务</h2>
        {error && (
          <p role="alert" className="admin-error">
            {error}
          </p>
        )}
        {data ? (
          <dl className="admin-system-list">
            {[
              ['版本', data.version],
              ['服务地址', data.origin],
              ['数据存储', data.storage],
              ['数据范围', data.scope],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          !error && <p role="status">正在读取…</p>
        )}
      </section>
      <section className="site-card admin-prose">
        <h2>访问与保存</h2>
        <p>
          管理员会话闲置 30 分钟失效，最长 8
          小时。启用共享存储后会话跨实例有效，轮换账号配置会使旧会话失效。
        </p>
        <p>
          反馈附件上限：13 张表、10 万个单元格、3
          MiB。超限整份拒绝，不截断。此限制仅用于反馈附件，不改变工具导入上限。
        </p>
        <p>
          反馈与处理记录保存在服务端，不与浏览器项目混用。导出和删除附件均记录操作轨迹。
        </p>
        <details>
          <summary>维护方式</summary>
          <p>
            账号配置、数据库和备份由服务器维护。停服后备份 user-data
            目录；不要将该目录放入静态托管或代码仓库。部署、密码轮换和恢复步骤见项目的后台运维说明。
          </p>
          <p>
            使用单个管理员账号；负责人字段不代表独立权限账号。模块使用页仅显示授权统计，不提供独立访客人数。邮件通知未配置时不会自动发送。
          </p>
        </details>
        <p>
          统计日报保留90天，去重凭据保留7天。清理仅处理已过期会话、限流和统计，不删除反馈、报表或审计。
        </p>
        <button
          className="secondary"
          disabled={maintaining}
          onClick={() => void cleanup()}
        >
          清理过期运行记录
        </button>
        {maintenance && <p role="status">{maintenance}</p>}
      </section>
    </div>
  )
}

export function AdminPage() {
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    const expire = () => setExpired(true)
    window.addEventListener('jx-admin-expired', expire)
    return () => window.removeEventListener('jx-admin-expired', expire)
  }, [])
  const [session, setSession] = useState<Session>(),
    [checking, setChecking] = useState(true)
  const [user, setUser] = useState('admin'),
    [password, setPassword] = useState(''),
    [otp, setOtp] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [view, setView] = useState<View>('overview'),
    [selected, setSelected] = useState<string>(),
    [dirty, setDirty] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void api<Session>('admin/session', { signal: controller.signal })
      .then(setSession)
      .catch((e) => {
        if (
          !controller.signal.aborted &&
          !(e instanceof ApiError && e.status === 401)
        )
          setError(errorText(e))
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false)
      })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!dirty) return
    const unload = (event: BeforeUnloadEvent) => event.preventDefault()
    const navigate = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const link = event.target.closest('a[href]')
      if (link && !window.confirm('处理草稿尚未保存，确定离开？')) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', unload)
    document.addEventListener('click', navigate, true)
    return () => {
      window.removeEventListener('beforeunload', unload)
      document.removeEventListener('click', navigate, true)
    }
  }, [dirty])
  const canLeave = () =>
    !dirty || window.confirm('处理草稿尚未保存，确定放弃？')
  function open(next: View) {
    if (canLeave()) {
      setView(next)
      setSelected(undefined)
      setDirty(false)
    }
  }
  async function login() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setSession(
        await api<Session>('admin/login', {
          method: 'POST',
          body: { user, password, otp },
        }),
      )
      setPassword('')
      setOtp('')
      setExpired(false)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function logout() {
    if (busy || !session || !canLeave()) return
    setBusy(true)
    setError('')
    try {
      await api('admin/logout', { method: 'POST', csrf: session.csrf })
      setSession(undefined)
      setSelected(undefined)
      setDirty(false)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setSession(undefined)
        setSelected(undefined)
        setDirty(false)
      } else setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  if (checking) return <p role="status">正在检查管理员会话…</p>
  if (!session)
    return (
      <section className="site-page admin-login">
        <div className="site-card support-form">
          <h1>管理后台</h1>
          <p className="admin-muted">使用本站管理员账号登录</p>
          {error && (
            <p className="admin-error" role="alert">
              {error}
            </p>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void login()
            }}
          >
            <label>
              账号
              <input
                required
                autoComplete="username"
                maxLength={80}
                value={user}
                onChange={(e) => setUser(e.target.value)}
              />
            </label>
            <label>
              密码
              <input
                required
                type="password"
                autoComplete="current-password"
                maxLength={256}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label>
              验证器验证码或恢复码（启用时必填）
              <input
                autoComplete="one-time-code"
                maxLength={80}
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
              />
            </label>
            <button disabled={busy}>{busy ? '登录中…' : '登录'}</button>
          </form>
          <Link className="text-link" to="/">
            返回工具首页
          </Link>
        </div>
      </section>
    )
  return (
    <section className="admin-page">
      <div className="admin-heading">
        <h1>管理后台</h1>
        <div className="button-row">
          <span className="admin-muted">{session.user}</span>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void logout()}
          >
            退出登录
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="admin-error">
          {error}
        </p>
      )}
      {expired && (
        <form
          className="site-card support-form"
          onSubmit={(event) => {
            event.preventDefault()
            void login()
          }}
        >
          <h2>重新登录</h2>
          <p>会话已过期，当前处理草稿保留。登录后可继续保存。</p>
          <label>
            登录密码
            <input
              type="password"
              required
              autoComplete="current-password"
              maxLength={256}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label>
            验证器验证码或恢复码
            <input
              autoComplete="one-time-code"
              maxLength={80}
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
            />
          </label>
          <button disabled={busy}>重新登录并继续</button>
        </form>
      )}
      <div className="admin-layout">
        <nav className="admin-sidebar" aria-label="后台导航">
          {Object.entries(views).map(([key, label]) => (
            <button
              key={key}
              className={view === key ? 'selected' : 'secondary'}
              aria-current={view === key ? 'page' : undefined}
              onClick={() => open(key as View)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="admin-content">
          <h2 className="admin-view-title">
            {selected ? '反馈详情' : views[view]}
          </h2>
          {selected ? (
            <AdminDetail
              key={selected}
              id={selected}
              csrf={session.csrf}
              onDirty={setDirty}
              onBack={() => open(view)}
            />
          ) : (
            <>
              {view === 'overview' && <AdminOverview onOpen={open} />}
              {(view === 'tickets' || view === 'reports') && (
                <AdminTickets
                  key={view}
                  reports={view === 'reports'}
                  onSelect={setSelected}
                />
              )}
              {view === 'audit' && <AdminAudit />}
              {view === 'system' && <AdminSystem csrf={session.csrf} />}
              {view === 'usage' && <AdminUsage />}
              {view === 'incidents' && (
                <AdminIncidents csrf={session.csrf} onDirty={setDirty} />
              )}
              {view === 'operations' && (
                <AdminSettings csrf={session.csrf} onDirty={setDirty} />
              )}
            </>
          )}
        </div>
      </div>
    </section>
  )
}
