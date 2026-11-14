import { useEffect, useState } from 'react'
import { telemetry, track } from './client'
import type { Settings } from './contracts'
import './operations.css'

const consentKey = 'jx-usage-consent-v1'
function readConsent() {
  try {
    return localStorage.getItem(consentKey) ?? ''
  } catch {
    return ''
  }
}
export function OperationsShell({ pathname }: { pathname: string }) {
  const [consent, setConsent] = useState(readConsent),
    [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState('')
  const onlineEdition = ['http:', 'https:'].includes(location.protocol)
  useEffect(() => {
    telemetry.setConsent(onlineEdition && consent === 'yes')
    return () => telemetry.setConsent(false)
  }, [consent, onlineEdition])
  useEffect(() => {
    if (
      ['/attendance', '/cleaning', '/statistics', '/chart'].includes(pathname)
    )
      track('visit')
  }, [pathname, consent])
  useEffect(() => {
    if (!onlineEdition) return
    const timer = window.setInterval(() => {
      void telemetry.flush()
    }, 10000)
    const flush = () => {
      if (document.visibilityState === 'hidden') void telemetry.flush()
    }
    const sync = (e: StorageEvent) => {
      if (e.key === consentKey) {
        const next = readConsent()
        telemetry.setConsent(next === 'yes')
        setConsent(next)
      }
    }
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('storage', sync)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('storage', sync)
    }
  }, [onlineEdition])
  useEffect(() => {
    if (!onlineEdition) return
    const controller = new AbortController()
    void fetch('/api/operations/public', {
      credentials: 'omit',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
    })
      .then(async (r) =>
        r.ok && r.headers.get('content-type')?.includes('application/json')
          ? ((await r.json()) as Settings)
          : undefined,
      )
      .then((value) => {
        if (
          !controller.signal.aborted &&
          typeof value?.notice === 'string' &&
          value.notice.length <= 500
        )
          setNotice(value.notice)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [onlineEdition])
  if (!onlineEdition || pathname === '/admin') return null
  function choose(value: string) {
    telemetry.setConsent(value === 'yes')
    try {
      localStorage.setItem(consentKey, value)
    } catch {
      /* Preference remains effective in this tab. */
    }
    setConsent(value)
    setEditing(false)
  }
  return (
    <div className="operations-shell">
      {notice && (
        <p className="operations-notice" role="status">
          {notice}
        </p>
      )}
      {!consent || editing ? (
        <section className="usage-consent" aria-label="使用统计授权">
          <div>
            <strong>帮助改进工具</strong>
            <p>
              是否允许发送模块、操作、成功或失败、耗时及版本？不发送文件内容、文件名或员工信息。拒绝不影响使用，可随时撤回；已汇总的统计不关联个人，无法按人删除。
            </p>
          </div>
          <div className="button-row">
            <button className="secondary" onClick={() => choose('no')}>
              不同意
            </button>
            <button onClick={() => choose('yes')}>同意统计</button>
          </div>
        </section>
      ) : (
        <button
          className="usage-preference secondary"
          onClick={() => setEditing(true)}
        >
          使用统计：{consent === 'yes' ? '已同意' : '未同意'}
        </button>
      )}
    </div>
  )
}
