import { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import cloudbase from '@cloudbase/js-sdk'
import type { Report } from './service'
import './panel.css'

const app = cloudbase.init({ env: import.meta.env.VITE_HELP_ENV_ID, region: 'ap-shanghai', persistence: 'session' })
const auth = app.auth({ persistence: 'session' })
const columns = { visit: '打开考勤', import: '成功导入', export: '成功导出' } as const
const stages = ['visit','import','export'] as const
/** 管理员登录后才查询真实统计，切换时段或登出时丢弃过期结果。 */
function Panel() {
  const [signed, setSigned] = useState(false)
  const [days, setDays] = useState<1|7>(7)
  const [tick, setTick] = useState(0)
  const [data, setData] = useState<Report>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { void auth.getSession().then(r => setSigned(!!r.data?.session)).catch(() => setSigned(false)) }, [])
  useEffect(() => {
    if (!signed) return
    let current = true
    setData(undefined); setError(''); setBusy(true)
    void app.callFunction({ name: 'jx-attendance-usage', data: { action: 'report', days } }).then(result => {
      if (!current) return
      const r = result.result as {ok?: boolean; data?: Report; error?: string}
      if (!r?.ok || !r.data) throw Error(r?.error || '统计服务暂不可用')
      setData(r.data)
    }).catch(e => { if (current) setError(e instanceof Error ? e.message : '读取失败') })
      .finally(() => { if (current) setBusy(false) })
    return () => { current = false }
  }, [signed, days, tick])
  return <><header><b>JX</b><strong>JX TOOLS</strong><span>管理后台</span>{signed && <a href="../#/help-admin">使用指南管理</a>}{signed && <button onClick={() => { setData(undefined); setSigned(false); setError(''); void auth.signOut().catch(() => setError('云端会话退出失败，请关闭浏览器')) }}>退出</button>}</header>
    <main><section className="title"><h1>考勤使用统计</h1>{signed && <div className="switch">{([1,7] as const).map(d => <button key={d} aria-pressed={d===days} onClick={() => { if (days!==d) {setData(undefined);setDays(d)} }}>{d===1?'今天':'近 7 天'}</button>)}</div>}</section>
    {!signed && <form onSubmit={e => {
      e.preventDefault();const f=new FormData(e.currentTarget);setBusy(true);setError('')
      void auth.signInWithPassword({username:String(f.get('user')),password:String(f.get('password'))}).then(r => {if (r.error) throw Error();setSigned(true)}).catch(() => setError('登录失败，请核对账号和密码')).finally(() => setBusy(false))
    }}><label>管理员账号<input name="user" autoComplete="username" required/></label><label>密码<input type="password" name="password" autoComplete="current-password" required/></label><button disabled={busy}>登录</button></form>}
    {error && <p role="alert">{error} {signed && <button onClick={() => setTick(tick+1)}>重试</button>}</p>}
    {signed && busy && <p role="status">正在读取…</p>}
    {signed && data && <><p>{data.from} 至 {data.to} · 北京时间</p><div className="cards">{stages.map(s => <article key={s} className={s==='import'?'focus':''}><h2>{columns[s]}</h2><strong>{data.totals[s].toLocaleString()} <small>台</small></strong></article>)}</div>
    <section className="table"><h2>每日数据</h2><table><thead><tr><th>日期</th>{stages.map(s => <th key={s}>{columns[s]}</th>)}</tr></thead><tbody>{data.days.map(d => <tr key={d.date}><td>{d.date}</td>{stages.map(s => <td key={s}>{d[s]}</td>)}</tr>)}</tbody></table></section><p>仅统计已授权的浏览器，按所选时段去重。</p></>}
    </main></>
}
createRoot(document.getElementById('root')!).render(<Panel/>)
