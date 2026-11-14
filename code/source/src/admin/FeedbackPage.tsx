import { reportPreviewRows } from './contracts'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, downloadJson, errorText } from './api'
import { categories, modules, statuses, validateReport } from './contracts'
import type { Category, Module, Receipt, Report, Status } from './contracts'
import { useDataTask } from '../workers/useDataTask'
import { DataPreview } from '../DataPreview'
import './admin.css'

export function FeedbackPage() {
  const [available, setAvailable] = useState(false),
    [service, setService] = useState('正在检查反馈服务…')
  const [module, setModule] = useState<Module>('attendance'),
    [category, setCategory] = useState<Category>('difficulty')
  const [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [steps, setSteps] = useState(''),
    [expected, setExpected] = useState(''),
    [actual, setActual] = useState('')
  const [contact, setContact] = useState(''),
    [version, setVersion] = useState('V41'),
    [environment, setEnvironment] = useState('')
  const [report, setReport] = useState<Report>(),
    [sheet, setSheet] = useState(0),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [receipt, setReceipt] = useState<Receipt>()
  const [lookupId, setLookupId] = useState(''),
    [lookupKey, setLookupKey] = useState(''),
    [lookup, setLookup] = useState<{
      title: string
      status: Status
      reply: string
      updatedAt: string
    }>()
  const lock = useRef(false),
    request = useRef({
      payload: '',
      id: crypto.randomUUID(),
      key:
        crypto.randomUUID().replaceAll('-', '') +
        crypto.randomUUID().replaceAll('-', ''),
    })
  const { task, processing, cancel } = useDataTask()
  useEffect(() => {
    const controller = new AbortController()
    void api<{ enabled: boolean }>('support/config', {
      signal: controller.signal,
    })
      .then((value) => {
        setAvailable(value.enabled)
        setService(value.enabled ? '' : '反馈服务暂不可用。')
      })
      .catch((e) => {
        if (!controller.signal.aborted) setService(errorText(e))
      })
    return () => controller.abort()
  }, [])
  const content = () => ({
    module,
    category,
    title,
    description,
    steps,
    expected,
    actual,
    contact,
    version,
    environment,
    ...(report ? { report } : {}),
  })
  async function read(file?: File) {
    if (!file) return
    setError('')
    setConsent(false)
    try {
      const project = await task('create', { file, tool: 'attendance' })
      setReport(
        validateReport({
          name: file.name,
          sheets: project.versions
            .filter((v) => v.kind === 'source')
            .map((v) => ({ name: v.sheetName, rows: v.rows })),
        }),
      )
      setSheet(0)
      setConsent(false)
    } catch (e) {
      setError(errorText(e))
    }
  }
  async function submit() {
    if (lock.current || processing) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const payload = JSON.stringify(content())
      if (request.current.payload && request.current.payload !== payload) {
        request.current.id = crypto.randomUUID()
        request.current.key =
          crypto.randomUUID().replaceAll('-', '') +
          crypto.randomUUID().replaceAll('-', '')
      }
      request.current.payload = payload
      const saved = await api<{ id: string }>('feedback', {
        method: 'POST',
        body: {
          ...content(),
          consent,
          requestId: request.current.id,
          receiptKey: request.current.key,
        },
      })
      setReceipt({ id: saved.id, key: request.current.key })
    } catch (e) {
      setError(errorText(e))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function track() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      setLookup(
        await api('feedback/lookup', {
          method: 'POST',
          body: { id: lookupId.trim(), key: lookupKey.trim() },
        }),
      )
    } catch (e) {
      setError(errorText(e))
      setLookup(undefined)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <section className="site-page support-page">
      <div className="admin-heading">
        <h1>支持与反馈</h1>
        <Link className="secondary" to="/help">
          使用帮助
        </Link>
      </div>
      {!available && (
        <p className="admin-notice" role="status">
          {service}
        </p>
      )}
      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      {receipt ? (
        <section className="site-card">
          <h2>反馈已提交</h2>
          <p>
            编号：<code>{receipt.id}</code>
          </p>
          <p>下载回执后可查询处理进度。查询密钥不公开，请妥善保管。</p>
          <div className="button-row">
            <button onClick={() => downloadJson(receipt, 'JX反馈回执.json')}>
              下载回执
            </button>
            <button
              className="secondary"
              onClick={() => {
                setLookupId(receipt.id)
                setLookupKey(receipt.key)
                void api<{
                  title: string
                  status: Status
                  reply: string
                  updatedAt: string
                }>('feedback/lookup', { method: 'POST', body: receipt })
                  .then(setLookup)
                  .catch((e) => setError(errorText(e)))
              }}
            >
              查看进度
            </button>
          </div>
        </section>
      ) : (
        <form
          className="site-card support-form"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <fieldset disabled={busy || processing}>
            <div className="admin-form-grid">
              <label>
                涉及工具
                <select
                  value={module}
                  onChange={(e) => setModule(e.target.value as Module)}
                >
                  {Object.entries(modules).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                问题类型
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as Category)}
                >
                  {Object.entries(categories).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              标题
              <input
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="一句话描述遇到的问题"
              />
            </label>
            <label>
              问题描述
              <textarea
                required
                rows={4}
                maxLength={6000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="你在做什么，遇到了什么困难？"
              />
            </label>
            <details>
              <summary>补充复现信息</summary>
              <label>
                操作步骤
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={steps}
                  onChange={(e) => setSteps(e.target.value)}
                />
              </label>
              <div className="admin-form-grid">
                <label>
                  预期结果
                  <textarea
                    maxLength={2000}
                    value={expected}
                    onChange={(e) => setExpected(e.target.value)}
                  />
                </label>
                <label>
                  实际结果
                  <textarea
                    maxLength={2000}
                    value={actual}
                    onChange={(e) => setActual(e.target.value)}
                  />
                </label>
                <label>
                  版本
                  <input
                    maxLength={80}
                    value={version}
                    onChange={(e) => setVersion(e.target.value)}
                  />
                </label>
                <label>
                  浏览器或设备
                  <input
                    maxLength={300}
                    value={environment}
                    onChange={(e) => setEnvironment(e.target.value)}
                    placeholder="可选，如 Edge / Windows"
                  />
                </label>
              </div>
            </details>
            <label>
              联系方式 <small>可选，仅管理员可见</small>
              <input
                maxLength={160}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
              />
            </label>
            <details>
              <summary>附上脱敏报表（可选）</summary>
              <p>
                仅发送你在此选择的表格内容。不会读取或上传当前本地项目。最多13张表、10万个单元格、解析后3
                MiB，不截断。
              </p>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                aria-label="反馈报表"
                onChange={(e) => {
                  void read(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              {report && (
                <>
                  <div className="button-row">
                    <strong>{report.name}</strong>
                    <select
                      aria-label="反馈预览工作表"
                      value={sheet}
                      onChange={(e) => setSheet(Number(e.target.value))}
                    >
                      {report.sheets.map((s, i) => (
                        <option key={s.name} value={i}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setReport(undefined)
                        setConsent(false)
                      }}
                    >
                      移除报表
                    </button>
                  </div>
                  <DataPreview
                    key={sheet}
                    rows={reportPreviewRows(report.sheets[sheet]?.rows ?? [])}
                    pageSize={10}
                  />
                </>
              )}
            </details>
            <label className="admin-checkbox">
              <input
                type="checkbox"
                required
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              我已核对以上内容，同意将反馈{report ? '及所选报表' : ''}
              发送给本站管理员，并确认有权提供这些信息。
            </label>
            <div className="button-row">
              <button disabled={!available}>
                {busy ? '提交中…' : '提交反馈'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => downloadJson(content(), 'JX反馈草稿.json')}
              >
                保存草稿到本机
              </button>
            </div>
          </fieldset>
          {processing && (
            <div className="button-row" role="status">
              正在读取报表…
              <button type="button" className="secondary" onClick={cancel}>
                取消读取
              </button>
            </div>
          )}
        </form>
      )}
      <section className="site-card support-form">
        <h2>查询处理进度</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void track()
          }}
        >
          <div className="admin-form-grid">
            <label>
              反馈编号
              <input
                required
                value={lookupId}
                onChange={(e) => setLookupId(e.target.value)}
                maxLength={100}
              />
            </label>
            <label>
              查询密钥
              <input
                required
                type="password"
                value={lookupKey}
                onChange={(e) => setLookupKey(e.target.value)}
                maxLength={100}
              />
            </label>
          </div>
          <button disabled={!available || busy}>查询进度</button>
        </form>
        {lookup && (
          <div className="support-reply">
            <strong>
              {lookup.title} · {statuses[lookup.status]}
            </strong>
            <p>{lookup.reply || '管理员尚未发布答复。'}</p>
            <small>{new Date(lookup.updatedAt).toLocaleString('zh-CN')}</small>
          </div>
        )}
      </section>
    </section>
  )
}
