import { useEffect, useRef, useState } from 'react'
import { adminCall, adminConfigured, developmentApi, hasSession, login, logout, prepareImage } from './client'
import { builtinHelp, builtinImageIds, imageSource } from './builtin'
import { moveItem, removeArticle, validateHelp, type EditableArticle, type HelpDocument, type HelpRevision, type HelpState } from './model'
import './help-admin.css'
type Loaded = { state: HelpState | null; images: Record<string, string> }
const newId = () => crypto.randomUUID()
export function HelpAdmin() {
  const [signedIn, setSignedIn] = useState(false), [username, setUsername] = useState(''), [password, setPassword] = useState('')
  const [doc, setDoc] = useState<HelpDocument>(structuredClone(builtinHelp)), [saved, setSaved] = useState(JSON.stringify(builtinHelp))
  const [revision, setRevision] = useState(0), [publishedId, setPublishedId] = useState<string | null>(null)
  const [category, setCategory] = useState(builtinHelp.categories[0].id), [active, setActive] = useState(builtinHelp.articles[0].id)
  const [images, setImages] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [failed, setFailed] = useState(false)
  const [note, setNote] = useState(''), [source, setSource] = useState(''), [history, setHistory] = useState<Omit<HelpRevision, 'document'>[]>([])
  const [preview, setPreview] = useState(false), previewDialog = useRef<HTMLDialogElement>(null)
  const dirty = JSON.stringify(doc) !== saved
  const article = doc.articles.find(a => a.id === active)
  const articles = doc.articles.filter(a => a.categoryId === category)
  function accept(state: HelpState | null, urls?: Record<string, string>) {
    const next = state ? validateHelp(state.draft, builtinImageIds) : structuredClone(builtinHelp)
    setDoc(next); setSaved(JSON.stringify(next)); setRevision(state?.revision ?? 0); setPublishedId(state?.publishedId ?? null)
    if (urls) setImages(urls)
    setCategory(next.categories[0].id); setActive(next.articles[0].id)
  }
  async function run(work: () => Promise<void>) {
    setBusy(true); setMessage(''); setFailed(false)
    try { await work() } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : '操作失败，请重试') } finally { setBusy(false) }
  }
  async function load() { const data = await adminCall<Loaded>('read'); accept(data.state, data.images); setSignedIn(true) }
  useEffect(() => {
    let alive = true
    if (adminConfigured) void hasSession().then(async ready => {
      if (!ready) return
      const data = await adminCall<Loaded>('read')
      if (alive) { accept(data.state, data.images); setSignedIn(true) }
    }).catch(() => { if (alive) setMessage('请重新登录管理员账号') })
    return () => { alive = false }
  }, [])
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty || busy) event.preventDefault() }
    const beforeLink = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null
      if ((dirty || busy) && link?.href && !link.href.endsWith('#/help-admin') && !confirm('当前有未保存的修改或进行中的操作，确定离开吗？')) { event.preventDefault(); event.stopPropagation() }
    }
    window.addEventListener('beforeunload', beforeUnload); document.addEventListener('click', beforeLink, true)
    return () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', beforeLink, true) }
  }, [dirty, busy])
  useEffect(() => { if (preview) previewDialog.current?.showModal() }, [preview])
  function editArticle(update: Partial<EditableArticle>) { setDoc(current => ({ ...current, articles: current.articles.map(a => a.id === active ? { ...a, ...update } : a) })) }
  function chooseCategory(id: string) { setCategory(id); setActive(doc.articles.find(a => a.categoryId === id)?.id ?? '') }
  function addCategory() { const id = newId(); setDoc({ ...doc, categories: [...doc.categories, { id, title: '新分类' }] }); setCategory(id); setActive('') }
  function addArticle() {
    const id = newId(); setDoc({ ...doc, articles: [...doc.articles, { id, categoryId: category, title: '新问题', steps: [{ id: newId(), title: '操作步骤', text: '', image: '' }], result: '', related: [] }] }); setActive(id)
  }
  function exportDraft() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'jx-attendance-help-draft.json'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  async function save() { const next = validateHelp(doc, builtinImageIds); const state = await adminCall<HelpState>('save', { revision, document: next }); setDoc(next); setRevision(state.revision); setSaved(JSON.stringify(next)); setMessage('草稿已保存，用户看到的版本未改变') }
  async function publish(restoreId?: string) {
    if (dirty) throw Error('请先保存草稿，再发布或回退')
    if (!note.trim()) throw Error('请填写发布说明')
    if (!confirm(restoreId ? '将该历史版本重新发布给所有用户，并替换当前草稿，确定继续吗？' : '确认将当前草稿发布给所有用户？')) return
    const state = await adminCall<HelpState>(restoreId ? 'rollback' : 'publish', { revision, note, version: restoreId })
    accept(state)
    try { const loaded = await adminCall<Loaded>('read'); setImages(loaded.images) } catch { /* Publication has succeeded; do not misreport a later image refresh failure as a failed publish. */ }
    setNote(''); setHistory([]); setMessage(restoreId ? '历史版本已重新发布' : '发布成功，用户下次打开帮助时可读取新版本')
  }
  return <section className="help-admin" aria-label="考勤帮助管理">
    <header className="help-admin-heading"><div><h1>帮助内容管理</h1><p>考勤使用帮助</p></div><a className="secondary" href="#/attendance">返回考勤</a></header>
    {developmentApi && <p role="status" className="help-admin-notice">本机验收环境 · 使用虚构账号及内存数据，不会发布到腾讯云</p>}
    {!adminConfigured && <p className="help-admin-notice">管理员服务尚未接入。配置 CloudBase 身份认证、帮助云函数及安全域名后可登录；离线文件只提供内置帮助。</p>}
    {message && <p role={failed ? 'alert' : 'status'} className={failed ? 'help-admin-error' : 'help-admin-notice'}>{message}</p>}
    {!signedIn ? <form className="help-admin-login" onSubmit={event => { event.preventDefault(); void run(async () => { try { await login(username, password); await load() } finally { setPassword('') } }) }}>
      <h2>管理员登录</h2><label>账号<input autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required maxLength={100} /></label>
      <label>密码<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required maxLength={128} /></label>
      <button disabled={!adminConfigured || busy}>{busy ? '正在登录…' : '登录'}</button>
    </form> : <>
      <div className="help-admin-toolbar"><span>{dirty ? '有未保存修改' : '草稿已同步'} · {publishedId ? '已有发布版本' : '尚未发布'}</span>
        <button className="secondary" disabled={busy} onClick={() => { setPreview(true) }}>预览</button>
        <button className="secondary" disabled={busy} onClick={exportDraft}>导出草稿</button>
        <button className="secondary" disabled={busy} onClick={() => { if (!dirty || confirm('重新载入会丢弃当前未保存修改，是否继续？')) void run(load) }}>重新载入</button>
        <button disabled={busy} onClick={() => void run(save)}>{busy ? '处理中…' : '保存草稿'}</button>
        <button className="secondary" disabled={busy} onClick={() => { if (!dirty || confirm('有未保存修改，仍要退出吗？')) void run(async () => { await logout(); setSignedIn(false); setDoc(structuredClone(builtinHelp)); setSaved(JSON.stringify(builtinHelp)); setImages({}); setHistory([]) }) }}>退出登录</button>
      </div>
      <fieldset className="help-admin-layout" disabled={busy}>
        <aside><div className="help-admin-row"><h2>问题分类</h2><button className="secondary" onClick={addCategory} disabled={doc.categories.length >= 32}>新增分类</button></div>
          {doc.categories.map((c, index) => <div className="help-admin-category" key={c.id}><button aria-pressed={category === c.id} onClick={() => chooseCategory(c.id)}>{c.title}</button><button aria-label={`上移分类：${c.title}`} disabled={!index} onClick={() => setDoc({ ...doc, categories: moveItem(doc.categories, index, -1) })}>↑</button><button aria-label={`下移分类：${c.title}`} disabled={index === doc.categories.length - 1} onClick={() => setDoc({ ...doc, categories: moveItem(doc.categories, index, 1) })}>↓</button></div>)}
          <label>分类名称<input maxLength={60} value={doc.categories.find(c => c.id === category)?.title ?? ''} onChange={e => setDoc({ ...doc, categories: doc.categories.map(c => c.id === category ? { ...c, title: e.target.value } : c) })} /></label>
          <button className="secondary" disabled={doc.categories.length === 1} onClick={() => { if (!confirm(`删除分类及其中 ${articles.length} 个问题？保存发布前不影响用户。`)) return; let next = doc; for (const a of articles) next = removeArticle(next, a.id); const cats = next.categories.filter(c => c.id !== category); setDoc({ ...next, categories: cats }); setCategory(cats[0].id); setActive(next.articles.find(a => a.categoryId === cats[0].id)?.id ?? '') }}>删除分类</button>
          <hr /><div className="help-admin-row"><h2>问题</h2><button className="secondary" onClick={addArticle} disabled={doc.articles.length >= 300}>新增问题</button></div>
          {articles.map((a, index) => <div className="help-admin-category" key={a.id}><button aria-pressed={a.id === active} onClick={() => setActive(a.id)}>{a.title}</button><button aria-label={`上移问题：${a.title}`} disabled={!index} onClick={() => { const other = articles[index - 1], next = [...doc.articles], i = next.indexOf(a), j = next.indexOf(other); [next[i], next[j]] = [next[j], next[i]]; setDoc({ ...doc, articles: next }) }}>↑</button><button aria-label={`下移问题：${a.title}`} disabled={index === articles.length - 1} onClick={() => { const other = articles[index + 1], next = [...doc.articles], i = next.indexOf(a), j = next.indexOf(other); [next[i], next[j]] = [next[j], next[i]]; setDoc({ ...doc, articles: next }) }}>↓</button></div>)}
        </aside>
        <div className="help-admin-editor">{!article ? <p>在左侧新增或选择一个问题。</p> : <>
          <div className="help-admin-row"><h2>编辑问题</h2><button className="secondary" disabled={doc.articles.length === 1} onClick={() => { if (confirm('删除此问题及其相关链接？')) { const next = removeArticle(doc, article.id); setDoc(next); setActive(next.articles.find(a => a.categoryId === category)?.id ?? '') } }}>删除问题</button></div>
          <label>问题标题<input maxLength={160} value={article.title} onChange={e => editArticle({ title: e.target.value })} /></label>
          <label>所属分类<select aria-label="所属分类" value={article.categoryId} onChange={e => { editArticle({ categoryId: e.target.value }); setCategory(e.target.value) }}>{doc.categories.map(c => <option value={c.id} key={c.id}>{c.title}</option>)}</select></label>
          {article.steps.map((step, index) => <section className="help-admin-step" key={step.id}><div className="help-admin-row"><h3>步骤 {index + 1}</h3><div><button aria-label={`上移步骤 ${index + 1}`} disabled={!index} onClick={() => editArticle({ steps: moveItem(article.steps, index, -1) })}>↑</button><button aria-label={`下移步骤 ${index + 1}`} disabled={index === article.steps.length - 1} onClick={() => editArticle({ steps: moveItem(article.steps, index, 1) })}>↓</button><button className="secondary" disabled={article.steps.length === 1} onClick={() => { if (confirm('删除这个步骤？')) editArticle({ steps: article.steps.filter(s => s.id !== step.id) }) }}>删除步骤</button></div></div>
            <label>步骤标题<input maxLength={120} value={step.title} onChange={e => editArticle({ steps: article.steps.map(s => s.id === step.id ? { ...s, title: e.target.value } : s) })} /></label>
            <label>操作说明<textarea aria-label="操作说明" rows={4} maxLength={6000} value={step.text} onChange={e => editArticle({ steps: article.steps.map(s => s.id === step.id ? { ...s, text: e.target.value } : s) })} /></label>
            <label>配图<select aria-label="配图" value={step.image} onChange={e => editArticle({ steps: article.steps.map(s => s.id === step.id ? { ...s, image: e.target.value } : s) })}><option value="">不使用图片</option>{[...builtinImageIds].map(id => <option value={`builtin:${id}`} key={id}>{id}</option>)}{Object.keys(images).map(id => <option value={id} key={id}>已上传 {id.slice(-8)}</option>)}</select></label>
            {imageSource(step.image, images) && <img className="help-admin-thumbnail" src={imageSource(step.image, images)} alt={step.title} />}
            <label>图片来源版本与场景<input value={source} maxLength={200} placeholder="例如：cd795ea · 导入文件" onChange={e => setSource(e.target.value)} /></label>
            <label className="help-admin-upload">上传新图片<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; void run(async () => { if (!source.trim()) throw Error('请先填写图片来源版本与场景'); const base64 = await prepareImage(file); const uploaded = await adminCall<{ id: string; url: string }>('upload', { base64, source }); setImages(current => ({ ...current, [uploaded.id]: uploaded.url })); editArticle({ steps: article.steps.map(s => s.id === step.id ? { ...s, image: uploaded.id } : s) }); setMessage('图片已上传，请保存草稿') }) }} /></label>
          </section>)}
          <button className="secondary" disabled={article.steps.length >= 40} onClick={() => editArticle({ steps: [...article.steps, { id: newId(), title: '操作步骤', text: '', image: '' }] })}>新增步骤</button>
          <label>完成检查<textarea aria-label="完成检查" rows={3} value={article.result} maxLength={2000} onChange={e => editArticle({ result: e.target.value })} /></label>
          <details><summary>相关问题（最多20个）</summary>{doc.articles.filter(a => a.id !== article.id).map(a => <label className="help-admin-checkbox" key={a.id}><input type="checkbox" checked={article.related.includes(a.id)} disabled={!article.related.includes(a.id) && article.related.length >= 20} onChange={e => editArticle({ related: e.target.checked ? [...article.related, a.id] : article.related.filter(id => id !== a.id) })} />{a.title}</label>)}</details>
        </>}</div>
      </fieldset>
      <section className="help-admin-publish"><h2>发布与历史</h2><label>本次发布说明<input value={note} maxLength={200} onChange={e => setNote(e.target.value)} placeholder="简要说明本次修改" /></label><div className="help-admin-row"><button disabled={busy || dirty || revision === 0} onClick={() => void run(() => publish())}>发布给所有用户</button><button className="secondary" disabled={busy} onClick={() => void run(async () => { setHistory(await adminCall<Omit<HelpRevision, 'document'>[]>('history')); setMessage('显示最近100个发布版本，完整历史保留在数据库') })}>查看发布历史</button></div>{history.map(item => <div className="help-admin-history" key={item.id}><span>{new Date(item.createdAt).toLocaleString()} · {item.note}{publishedId === item.id ? '（当前）' : ''}</span><button className="secondary" disabled={busy || dirty || item.id === publishedId} onClick={() => void run(() => publish(item.id))}>回退到此版本</button></div>)}</section>
    </>}
    <dialog ref={previewDialog} className="help-admin-preview" onCancel={() => setPreview(false)} onClose={() => setPreview(false)}>{preview && <><header className="help-admin-row"><h2>草稿预览</h2><button className="secondary" aria-label="关闭草稿预览" onClick={() => { previewDialog.current?.close(); setPreview(false) }}>×</button></header><p>预览不会保存或发布。</p>{doc.categories.map(c => <section key={c.id}><h2>{c.title}</h2>{doc.articles.filter(a => a.categoryId === c.id).map(a => <article key={a.id}><h3>{a.title}</h3><ol>{a.steps.map(s => <li key={s.id}><h4>{s.title}</h4><p>{s.text}</p>{imageSource(s.image, images) && <img src={imageSource(s.image, images)} alt={s.title} />}</li>)}</ol><p>完成检查：{a.result}</p></article>)}</section>)}</>}</dialog>
  </section>
}
