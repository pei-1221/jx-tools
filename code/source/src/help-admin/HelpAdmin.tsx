import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { adminCall as request, adminConfigured, developmentApi, localHelp, hasSession, login, logout, prepareImage } from './client'
import { addScenarioChapter, builtinHelp } from './builtin'
import { moveItem, removeArticle, validateHelp, type EditableArticle, type HelpDocument, type HelpRevision, type HelpState } from './model'
import { guides, guideImage, type Guide } from './guides'
import { targetNames } from '../statistics-guide/content'
import { previewGuide } from '../attendance/AttendanceHelp'
import { GuideArticle, type GuideZoom } from './GuideArticle'
import './help-admin.css'
type Loaded = { published: HelpDocument | null; state: HelpState | null; images: Record<string, string> }
/** 为草稿中新建的条目生成唯一 ID。 */
const newId = () => crypto.randomUUID()
/** 编辑、预览和发布考勤帮助内容。 */
export function HelpAdmin() {
  const [signedIn, setSignedIn] = useState(false), [username, setUsername] = useState(''), [password, setPassword] = useState('')
  const [doc, setDoc] = useState<HelpDocument>(structuredClone(builtinHelp)), [saved, setSaved] = useState(JSON.stringify(builtinHelp))
  const [revision, setRevision] = useState(0), [publishedId, setPublishedId] = useState<string | null>(null)
  const [category, setCategory] = useState(builtinHelp.categories[0].id), [active, setActive] = useState(builtinHelp.articles[0].id)
  const [images, setImages] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [failed, setFailed] = useState(false)
  const [note, setNote] = useState(''), [source, setSource] = useState(''), [history, setHistory] = useState<Omit<HelpRevision, 'document'>[]>([])
  const [guide, setGuide] = useState<Guide>('attendance')
  const [editing, setEditing] = useState(false), [query, setQuery] = useState('')
  const [published, setPublished] = useState<HelpDocument>(builtinHelp)
  const [showDraft, setShowDraft] = useState(false)
  const [zoom, setZoom] = useState<GuideZoom>()
  const lightbox = useRef<HTMLDialogElement>(null)
  const articleHeading = useRef<HTMLHeadingElement>(null)
  const [release, setRelease] = useState(false)
  const { name, imageIds: builtinImageIds } = guides[guide]
  const imageSource = /* 用当前模块的资源索引解析配图。 */ (id: string, urls: Record<string, string>) => guideImage(guide, id, urls)
  /** 按模块选择对应的后台调用名称。 */
  function adminCall<T>(action: string, params?: Record<string, unknown>) {
    return request<T>(guide === 'attendance' ? action : guide + ':' + action, params)
  }
  const dirty = JSON.stringify(doc) !== saved
  const visible = editing || showDraft ? doc : published
  const ordered = visible.categories.flatMap(/* 按目录顺序收集可见文章。 */ c => visible.articles.filter(/* 筛出当前分类的文章。 */ a => a.categoryId === c.id))
  const article = visible.articles.find(/* 从草稿中定位当前编辑的问题，以便只改这一篇内容。 */ a => a.id === active)
  const articles = doc.articles.filter(/* 保留满足“分类标识等于category”的记录。 */ a => a.categoryId === category)
  /** 接收服务端状态并同步编辑器中的草稿及图片。 */
  function accept({ state, published: version, images: urls }: Loaded, module: Guide = guide) {
    const next = state ? validateHelp(state.draft, guides[module].imageIds) : structuredClone(guides[module].document)
    setDoc(next); setSaved(JSON.stringify(next)); setRevision(state?.revision ?? 0); setPublishedId(state?.publishedId ?? null)
    const live = state?.publishedId ? (version ? validateHelp(version, guides[module].imageIds) : next) : guides[module].document
    setPublished(live); setShowDraft(false); setImages(urls)
    const selected = live.articles.find(/* 保留当前模块仍存在的选中文章。 */ a => module === guide && a.id === active) ?? live.articles[0]
    setCategory(selected.categoryId); setActive(selected.id)
  }
  /** 包装异步编辑操作，统一处理等待状态和错误。 */
  async function run(work: () => Promise<void>) {
    setBusy(true); setMessage(''); setFailed(false)
    try { await work() } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : '操作失败，请重试') } finally { setBusy(false) }
  }
  /** 加载管理员可见的编辑状态。 */
  async function load() { const data = await adminCall<Loaded>('read'); accept(data); setSignedIn(true) }
  /** 读取指定模块的最新指南及后台状态。 */
  async function openModule(module: Guide) {
    const data = await request<Loaded>(module === 'attendance' ? 'read' : module + ':read')
    accept(data, module)
    setGuide(module); setHistory([]); setNote(''); setQuery(''); setRelease(false); setSource('')
  }
  const restoreSession = useEffectEvent(/* 接收登录后初次加载的考勤指南。 */ (data: Loaded) => { accept(data, 'attendance'); setSignedIn(true) })
  /** 阅读时按目录跳转到文章标题。 */
  function choose(id: string) {
    const selected = visible.articles.find(/* 按文章编号定位要展示的正文。 */ item => item.id === id)
    if (!selected) return
    setCategory(selected.categoryId); setActive(id)
    requestAnimationFrame(/* 渲染后将被遮挡的文章标题滚入视区。 */ () => {
      const title = articleHeading.current
      if (title && title.getBoundingClientRect().top < 55) title.scrollIntoView({ block: 'start' })
      title?.focus({ preventScroll: true })
    })
  }
  useEffect(/* 同步组件与外部状态，判断编辑器是否拥有有效的登录会话。 */ () => {
    let alive = true
    if (adminConfigured) void hasSession().then(/* 成功返回后，调用帮助管理服务并校验响应结构，接收服务端状态并同步编辑器中的草稿及图片。 */ async ready => {
      if (!ready) return
      const data = await request<Loaded>('read')
      if (alive) restoreSession(data)
    }).catch(/* 发生异常时，更新message为“请重新登录管理员账号”。 */ () => { if (alive) setMessage('请重新登录管理员账号') })
    return /* 退出当前作用域时，更新alive。 */ () => { alive = false }
  }, [])
  useEffect(/* 同步组件与外部状态，注册事件监听。 */ () => {
    /** 离开页面前检查未保存修改。 */
    const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty || busy) event.preventDefault() }
    /** 跳转链接前保护未提交的草稿。 */
    const beforeLink = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null
      if ((dirty || busy) && link?.href && !link.href.endsWith('#/help-admin') && !confirm('当前有未保存的修改或进行中的操作，确定离开吗？')) { event.preventDefault(); event.stopPropagation() }
    }
    window.addEventListener('beforeunload', beforeUnload); document.addEventListener('click', beforeLink, true)
    return /* 退出当前作用域时，解绑事件监听。 */ () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', beforeLink, true) }
  }, [dirty, busy])
  /** 将当前问题的修改合入草稿。 */
  function editArticle(update: Partial<EditableArticle>) { setDoc(/* 按原状态更新 Doc，组装包含articles的记录。 */ current => ({ ...current, articles: current.articles.map(/* 把本次编辑合并到当前问题，保留其他问题原有的版本内容。 */ a => a.id === active ? { ...a, ...update } : a) })) }
  /** 切换分类并选择分类下的问题。 */
  function chooseCategory(id: string) { setCategory(id); setActive(doc.articles.find(/* 查找首个满足“分类标识等于标识”的记录。 */ a => a.categoryId === id)?.id ?? '') }
  /** 在草稿中创建分类。 */
  function addCategory() { const id = newId(); setDoc({ ...doc, categories: [...doc.categories, { id, title: '新分类' }] }); setCategory(id); setActive('') }
  /** 在当前分类下新建问题。 */
  function addArticle() {
    const id = newId(); setDoc({ ...doc, articles: [...doc.articles, { id, categoryId: category, title: '新问题', steps: [{ id: newId(), title: '操作步骤', text: '', image: '' }], result: '', related: [] }] }); setActive(id)
  }
  /** 下载当前编辑草稿的副本。 */
  function exportDraft() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'jx-' + guide + '-help-draft.json'; anchor.click(); setTimeout(/* 草稿备份下载触发后释放临时链接。 */ () => URL.revokeObjectURL(url), 1000)
  }
  /** 按当前修订号保存草稿。 */
  async function save() { const next = validateHelp(doc, builtinImageIds); const state = await adminCall<HelpState>('save', { revision, document: next }); setDoc(next); setRevision(state.revision); setSaved(JSON.stringify(next)); setEditing(false); setShowDraft(true); setSource(''); setMessage('') }
  /** 提交发布说明并发布已核对的帮助版本。 */
  async function publish(restoreId?: string) {
    if (dirty) throw Error('请先保存草稿，再发布或回退')
    if (!note.trim()) throw Error('请填写发布说明')
    if (!confirm(restoreId ? '将该历史版本重新发布给所有用户，并替换当前草稿，确定继续吗？' : '确认将当前草稿发布给所有用户？')) return
    const state = await adminCall<HelpState>(restoreId ? 'rollback' : 'publish', { revision, note, version: restoreId })
    accept({ state, published: null, images })
    try { const loaded = await adminCall<Loaded>('read'); setImages(loaded.images) } catch { /* Publication has succeeded; do not misreport a later image refresh failure as a failed publish. */ }
    setNote(''); setRelease(false); setHistory([]); setMessage(restoreId ? '历史版本已重新发布' : '发布成功，用户下次打开帮助时可读取新版本')
  }
  return <section className="help-admin" aria-label="使用指南管理">
    <header className="help-admin-heading"><h1>使用指南</h1>{signedIn && <button className="secondary" disabled={busy} onClick={/* 退出前确认是否放弃当前编辑。 */ () => {
      if (!dirty || confirm('放弃未保存的修改并退出？')) void run(/* 结束后台会话并清理指南编辑状态。 */ async () => {
        await logout(); setSignedIn(false); setEditing(false); setRelease(false); setImages({}); setHistory([]); setGuide('attendance')
        setDoc(structuredClone(builtinHelp)); setSaved(JSON.stringify(builtinHelp)); setNote(''); setQuery('')
      })
    }}>退出登录</button>}</header>
    {(developmentApi || localHelp) && <p role="status" className="help-admin-notice">本机验收环境 · 数据仅在本次验收中有效，发布仅供本机查看</p>}
    {!adminConfigured && <p className="help-admin-notice">管理员服务尚未接入。配置 CloudBase 身份认证、帮助云函数及安全域名后可登录；离线文件只提供内置帮助。</p>}
    {message && <p role={failed ? 'alert' : 'status'} className={failed ? 'help-admin-error' : 'help-admin-notice'}>{message}</p>}
    {!signedIn ? <form className="help-admin-login" onSubmit={/* 提交表单时，包装异步编辑操作，统一处理等待状态和错误。 */ event => { event.preventDefault(); void run(/* 登录成功后获取可编辑内容，操作结束时清除输入的密码。 */ async () => { try { await login(username, password); await load() } finally { setPassword('') } }) }}>
      <h2>管理员登录</h2><label>账号<input autoComplete="username" value={username} onChange={/* 输入或选择改变时，更新username。 */ e => setUsername(e.target.value)} required maxLength={100} /></label>
      <label>密码<input type="password" autoComplete="current-password" value={password} onChange={/* 输入或选择改变时，更新密码。 */ e => setPassword(e.target.value)} required maxLength={128} /></label>
      <button disabled={!adminConfigured || busy}>{busy ? '正在登录…' : '登录'}</button>
    </form> : <>
      <div className="help-admin-toolbar"><div className="guide-tabs" aria-label="选择指南">{(['attendance','cleaning','statistics'] as const).map(/* 按模块显示指南后台切换按钮。 */ id =>
        <button key={id} aria-pressed={guide === id || (id === 'statistics' && guide === 'statisticsTour')} disabled={editing || busy} onClick={/* 打开用户选中的另一份指南。 */ () => { if (id !== guide) void run(/* 读取新模块的发布和草稿状态。 */ () => openModule(id)) }}>{guides[id].name}</button>)}</div>
        <span role="status" title={publishedId ?? undefined}>{editing ? (dirty ? '有未保存修改' : '编辑中') : showDraft ? '草稿已保存' : publishedId ? '已发布版本' : (developmentApi || localHelp) ? '随包指南' : '内置版本'}</span>
        <button className="secondary" disabled={editing || busy} onClick={/* 以读者视图预览当前草稿。 */ () => previewGuide({ guide, document: doc, images, article: active })}>预览草稿</button>
        <button disabled={editing || busy || revision === 0} onClick={/* 打开发布确认并预填本次说明。 */ () => { setRelease(!release); if (!note) setNote(name + '使用指南更新') }}>发布</button>
      </div>
      {(guide==='statistics'||guide==='statisticsTour') && <div className="guide-actions" style={{marginBottom:14}}><div className="guide-tabs">{(['statistics','statisticsTour'] as const).map(id=><button key={id} aria-pressed={guide===id} disabled={editing||busy} onClick={()=>{if(id!==guide)void run(()=>openModule(id))}}>{id==='statistics'?'帮助文章':'新手指引'}</button>)}</div></div>}
      {release && <div className="guide-release"><label>本次发布说明<input value={note} maxLength={200} onChange={/* 编辑发布说明。 */ e => setNote(e.target.value)} /></label><button className="secondary" disabled={busy} onClick={/* 收起发布确认区。 */ () => setRelease(false)}>取消发布</button><button disabled={busy} onClick={/* 提交当前指南的发布请求。 */ () => void run(/* 执行草稿发布。 */ () => publish())}>发布{name}指南</button></div>}
      <fieldset className="help-admin-layout" disabled={busy}>
        <aside><label className="guide-search">搜索操作或问题<input type="search" aria-label="搜索操作或问题" placeholder={guide.startsWith('statistics') ? '例如：显示期间、累计金额' : guide === 'attendance' ? '例如：休息日有打卡' : '例如：筛选、合计'} value={query} disabled={editing} onChange={/* 更新问题搜索文字。 */ e => setQuery(e.target.value)} /></label>
        {visible.categories.map(/* 按分类生成匹配的文章列表。 */ (c, chapter) => {
          const hits = visible.articles.filter(/* 在标题、完成检查和步骤正文中筛选。 */ a => a.categoryId === c.id && (!query.trim() || [a.title, a.result, ...a.steps.map(/* 拼接操作标题与说明供检索。 */ s => s.title + s.text)].join(' ').includes(query.trim())))
          if (query.trim() && !hits.length) return null
          return <details className="guide-chapter" key={c.id} open={category === c.id || !!query.trim()}><summary>{chapter + 1} {c.title}</summary>
            {hits.map(/* 展示每个命中问题的目录入口。 */ a => <button className="guide-leaf" key={a.id} aria-current={a.id === active ? 'page' : undefined} disabled={editing} onClick={/* 切换到指定问题的正文。 */ () => choose(a.id)}>{a.title}</button>)}</details>
        })}
        {editing && guide!=='statisticsTour' && <details className="guide-organize"><summary>管理目录</summary><div className="help-admin-row"><h2>问题分类</h2><button className="secondary" onClick={addCategory} disabled={doc.categories.length >= 32}>新增分类</button></div>
          {doc.categories.map(/* 按草稿定义的顺序列出帮助分类及可用管理操作。 */ (c, index) => <div className="help-admin-category" key={c.id}><button aria-pressed={category === c.id} onClick={/* 点击时，切换分类并选择分类下的问题。 */ () => chooseCategory(c.id)}>{c.title}</button><button aria-label={`上移分类：${c.title}`} disabled={!index} onClick={/* 点击时，更新doc。 */ () => setDoc({ ...doc, categories: moveItem(doc.categories, index, -1) })}>↑</button><button aria-label={`下移分类：${c.title}`} disabled={index === doc.categories.length - 1} onClick={/* 点击时，更新doc。 */ () => setDoc({ ...doc, categories: moveItem(doc.categories, index, 1) })}>↓</button></div>)}
          <label>分类名称<input maxLength={60} value={doc.categories.find(/* 查找首个满足“标识等于category”的记录。 */ c => c.id === category)?.title ?? ''} onChange={/* 输入或选择改变时，更新doc。 */ e => setDoc({ ...doc, categories: doc.categories.map(/* 转换 categories 中的每一项，按标识等于category选择对应结果。 */ c => c.id === category ? { ...c, title: e.target.value } : c) })} /></label>
          <button className="secondary" disabled={doc.categories.length === 1} onClick={/* 确认删除分类后处理其包含的问题，发布前仅影响当前草稿。 */ () => { if (!confirm(`删除分类及其中 ${articles.length} 个问题？保存发布前不影响用户。`)) return; let next = doc; for (const a of articles) next = removeArticle(next, a.id); const cats = next.categories.filter(/* 保留满足“标识不等于category”的记录。 */ c => c.id !== category); setDoc({ ...next, categories: cats }); setCategory(cats[0].id); setActive(next.articles.find(/* 查找首个满足“分类标识等于标识”的记录。 */ a => a.categoryId === cats[0].id)?.id ?? '') }}>删除分类</button>
          <hr /><div className="help-admin-row"><h2>问题</h2><button className="secondary" onClick={addArticle} disabled={doc.articles.length >= 300}>新增问题</button></div>
          {articles.map(/* 按当前分类顺序显示可选文章及排序操作。 */ (a, index) => <div className="help-admin-category" key={a.id}><button aria-pressed={a.id === active} onClick={/* 把此问题设为当前编辑对象。 */ () => setActive(a.id)}>{a.title}</button><button aria-label={`上移问题：${a.title}`} disabled={!index} onClick={/* 交换当前问题与上一问题在草稿列表中的位置。 */ () => { const other = articles[index - 1], next = [...doc.articles], i = next.indexOf(a), j = next.indexOf(other); [next[i], next[j]] = [next[j], next[i]]; setDoc({ ...doc, articles: next }) }}>↑</button><button aria-label={`下移问题：${a.title}`} disabled={index === articles.length - 1} onClick={/* 交换当前问题与下一问题在草稿列表中的位置。 */ () => { const other = articles[index + 1], next = [...doc.articles], i = next.indexOf(a), j = next.indexOf(other); [next[i], next[j]] = [next[j], next[i]]; setDoc({ ...doc, articles: next }) }}>↓</button></div>)}
        </details>}
        </aside>
        <div className="help-admin-editor">
        <div className="help-admin-row"><div><h2 tabIndex={-1} ref={articleHeading}>{article?.title ?? '当前分类'}</h2></div>
          {editing ? <div className="guide-actions"><button className="secondary" onClick={/* 从上次保存的文档恢复文章并结束编辑。 */ () => {
            const previous: HelpDocument = JSON.parse(saved)
            const selected = previous.articles.find(/* 找到上次保存的当前文章。 */ a => a.id === active) ?? previous.articles[0]
            const base = showDraft ? previous : published
            const target = base.articles.find(/* 在原目录中定位恢复后的文章。 */ a => a.id === selected.id) ?? base.articles[0]
            setDoc(previous); setActive(target.id); setCategory(target.categoryId); setEditing(false); setSource(''); setMessage('')
          }}>取消</button><button onClick={/* 完成编辑并保存当前草稿。 */ () => void run(save)}>完成</button></div> :
          <button className="secondary guide-pencil" title="编辑" aria-label="编辑指南文章" onClick={/* 选择当前文章并打开其编辑控件。 */ () => {
            const selected = doc.articles.find(/* 找到准备编辑的文章。 */ a => a.id === active) ?? doc.articles[0]
            setActive(selected.id); setCategory(selected.categoryId)
            setEditing(true); setRelease(false); setMessage('')
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m14 5 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 15z" /></svg></button>}</div>
        {!article ? <p>在左侧新增或选择一个问题。</p> : !editing ? <>
          <div className="guide-reader"><GuideArticle guide={guide} article={article} articles={ordered} images={images} choose={choose}
            onZoom={/* 在弹窗中显示所选图片。 */ image => { setZoom(image); lightbox.current?.showModal() }} /></div>
        </> : guide==='statisticsTour' ? <>
          <label>步骤标题<input maxLength={120} value={article.title} onChange={e=>editArticle({title:e.target.value,steps:[{...article.steps[0],title:e.target.value}]})}/></label>
          <label>指向的控件<select value={article.steps[0].target??'file'} onChange={e=>editArticle({steps:[{...article.steps[0],target:e.target.value}]})}>{Object.entries(targetNames).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
          <label>指引文字<textarea rows={3} maxLength={6000} value={article.steps[0].text} onChange={e=>editArticle({steps:[{...article.steps[0],text:e.target.value}]})}/></label>
          <div className="guide-actions">{([-1,1] as const).map(d=><button key={d} className="secondary" disabled={!doc.articles[doc.articles.indexOf(article)+d]} onClick={()=>setDoc({...doc,articles:moveItem(doc.articles,doc.articles.indexOf(article),d)})}>{d===-1?'上移步骤':'下移步骤'}</button>)}<button className="secondary" onClick={()=>{const id=newId();const next={...article,id,title:'新步骤',steps:[{id:newId(),title:'新步骤',text:'请填写操作说明',image:'',target:'file'}]};setDoc({...doc,articles:[...doc.articles,next]});setActive(id)}}>添加步骤</button><button className="secondary" disabled={doc.articles.length===1} onClick={()=>{if(confirm('删除当前指引步骤？')){const next=removeArticle(doc,article.id);setDoc(next);setActive(next.articles[0].id)}}}>删除步骤</button></div>
          {(() => {const target=article.steps[0].target??'file';return <figure><figcaption>控件位置预览</figcaption><img style={{maxWidth:'100%'}} src={'statistics/help/target-'+target+'.png'} alt={targetNames[target as keyof typeof targetNames]}/></figure>})()}
        </> : <>
          <div className="help-admin-row"><span /><button className="secondary" disabled={doc.articles.length === 1} onClick={/* 确认后移除问题和其他文章中指向它的相关链接。 */ () => { if (confirm('删除此问题及其相关链接？')) { const next = removeArticle(doc, article.id); setDoc(next); setActive(next.articles.find(/* 查找首个满足“分类标识等于category”的记录。 */ a => a.categoryId === category)?.id ?? '') } }}>删除问题</button></div>
          <label>问题标题<input maxLength={160} value={article.title} onChange={/* 输入或选择改变时，将当前问题的修改合入草稿。 */ e => editArticle({ title: e.target.value })} /></label>
          <details className="guide-extra"><summary>所属分类</summary><label>所属分类<select aria-label="所属分类" value={article.categoryId} onChange={/* 输入或选择改变时，将当前问题的修改合入草稿，更新category。 */ e => { editArticle({ categoryId: e.target.value }); setCategory(e.target.value) }}>{doc.categories.map(/* 转换 categories 中的每一项，生成下拉选项。 */ c => <option value={c.id} key={c.id}>{c.title}</option>)}</select></label></details>
          {article.steps.map(/* 转换 steps 中的每一项，生成内容区。 */ (step, index) => <section className="help-admin-step" key={step.id}><div className="help-admin-row"><h3>步骤 {index + 1}</h3><div><button aria-label={`上移步骤 ${index + 1}`} disabled={!index} onClick={/* 点击时，将当前问题的修改合入草稿。 */ () => editArticle({ steps: moveItem(article.steps, index, -1) })}>↑</button><button aria-label={`下移步骤 ${index + 1}`} disabled={index === article.steps.length - 1} onClick={/* 点击时，将当前问题的修改合入草稿。 */ () => editArticle({ steps: moveItem(article.steps, index, 1) })}>↓</button><button className="secondary" disabled={article.steps.length === 1} onClick={/* 确认后删除所选步骤，其他操作说明仍保留。 */ () => { if (confirm('删除这个步骤？')) editArticle({ steps: article.steps.filter(/* 保留满足“标识不等于步骤的标识”的记录。 */ s => s.id !== step.id) }) }}>删除步骤</button></div></div>
            <label>步骤标题<input maxLength={120} value={step.title} onChange={/* 输入或选择改变时，将当前问题的修改合入草稿。 */ e => editArticle({ steps: article.steps.map(/* 转换 steps 中的每一项，按标识等于步骤的标识选择对应结果。 */ s => s.id === step.id ? { ...s, title: e.target.value } : s) })} /></label>
            <label>操作说明<textarea aria-label="操作说明" rows={4} maxLength={6000} value={step.text} onChange={/* 输入或选择改变时，将当前问题的修改合入草稿。 */ e => editArticle({ steps: article.steps.map(/* 转换 steps 中的每一项，按标识等于步骤的标识选择对应结果。 */ s => s.id === step.id ? { ...s, text: e.target.value } : s) })} /></label>
            <div className="guide-step-image"><span>操作配图</span>
            {imageSource(step.image, images) && <img className="help-admin-thumbnail" src={imageSource(step.image, images)} alt={step.title} />}
            <details><summary>更换图片</summary>
            <label>配图<select aria-label="配图" value={step.image} onChange={/* 输入或选择改变时，将当前问题的修改合入草稿。 */ e => editArticle({ steps: article.steps.map(/* 转换 steps 中的每一项，按标识等于步骤的标识选择对应结果。 */ s => s.id === step.id ? { ...s, image: e.target.value } : s) })}><option value="">不使用图片</option>{[...builtinImageIds].map(/* 转换 [...builtinImageIds] 中的每一项，生成下拉选项。 */ id => <option value={`builtin:${id}`} key={id}>{id}</option>)}{Object.keys(images).map(/* 用已上传资源标识提供可重用的帮助图片选项。 */ id => <option value={id} key={id}>已上传 {id.slice(-8)}</option>)}</select></label>
            <label>图片来源版本与场景<input value={source} maxLength={200} placeholder="例如：cd795ea · 导入文件" onChange={/* 输入或选择改变时，更新来源。 */ e => setSource(e.target.value)} /></label>
            <label className="help-admin-upload">上传新图片<input type="file" accept="image/png,image/jpeg,image/webp" onChange={/* 输入或选择改变时，包装异步编辑操作，统一处理等待状态和错误。 */ e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; void run(/* 校验来源说明后读取并上传图片，成功后把资源绑定到草稿步骤。 */ async () => { if (!source.trim()) throw Error('请先填写图片来源版本与场景'); const base64 = await prepareImage(file); const uploaded = await adminCall<{ id: string; url: string }>('upload', { base64, source }); setImages(/* 按原状态更新 Images，组装包含[uploaded.id]的记录。 */ current => ({ ...current, [uploaded.id]: uploaded.url })); editArticle({ steps: article.steps.map(/* 转换 steps 中的每一项，按标识等于步骤的标识选择对应结果。 */ s => s.id === step.id ? { ...s, image: uploaded.id } : s) }); setMessage('图片已上传，请保存草稿') }) }} /></label>
            </details>{step.image && <button type="button" className="secondary" onClick={/* 清除指定步骤的图片关联。 */ () => editArticle({ steps: article.steps.map(/* 仅替换目标步骤的图片字段。 */ s => s.id === step.id ? { ...s, image: '' } : s) })}>移除图片</button>}</div>
          </section>)}
          <button className="secondary" disabled={article.steps.length >= 40} onClick={/* 点击时，将当前问题的修改合入草稿。 */ () => editArticle({ steps: [...article.steps, { id: newId(), title: '操作步骤', text: '', image: '' }] })}>新增步骤</button>
          <label>完成检查<textarea aria-label="完成检查" rows={3} value={article.result} maxLength={2000} onChange={/* 输入或选择改变时，将当前问题的修改合入草稿。 */ e => editArticle({ result: e.target.value })} /></label>
          <details><summary>相关问题（最多20个）</summary>{doc.articles.filter(/* 保留满足“标识不等于标识”的记录。 */ a => a.id !== article.id).map(/* 列出可以关联的其他问题，并反映当前已选关系。 */ a => <label className="help-admin-checkbox" key={a.id}><input type="checkbox" checked={article.related.includes(a.id)} disabled={!article.related.includes(a.id) && article.related.length >= 20} onChange={/* 输入或选择改变时，将当前问题的修改合入草稿。 */ e => editArticle({ related: e.target.checked ? [...article.related, a.id] : article.related.filter(/* 保留满足“标识不等于标识”的记录。 */ id => id !== a.id) })} />{a.title}</label>)}</details>
        </>}</div>
      </fieldset>
      <dialog ref={lightbox} className="guide-lightbox" aria-label="截图放大" onClose={/* 关闭后清理大图预览状态。 */ () => setZoom(undefined)}>
        {zoom && <><button type="button" autoFocus className="secondary" aria-label="关闭放大" onClick={/* 关闭图片弹窗。 */ () => lightbox.current?.close()}>关闭</button><div><img src={zoom.src} alt={zoom.title} /></div></>}
      </dialog>
      <details className="help-admin-publish"><summary>草稿与发布历史</summary>
        <div className="help-admin-row"><button className="secondary" onClick={exportDraft}>导出草稿</button>
        <button className="secondary" disabled={busy} onClick={/* 重新加载前确认未保存的编辑。 */ () => { if (!dirty || confirm('重新载入会丢弃当前未保存修改，是否继续？')) void run(/* 读取最新版本并回到查看态。 */ async () => { await load(); setEditing(false) }) }}>重新载入</button>
        {guide === 'attendance' && !doc.categories.some(/* 判断考勤场景章节是否已存在。 */ c => c.id === 'chapter-8') && <button className="secondary" disabled={busy} onClick={/* 添加场景章节并进入编辑态。 */ () => {setDoc(addScenarioChapter(doc)); setEditing(true)}}>加入考勤场景示例</button>}
        <button className="secondary" disabled={busy} onClick={/* 点击时，包装异步编辑操作，统一处理等待状态和错误。 */ () => void run(/* 在任务内执行，更新history，调用帮助管理服务并校验响应结构。 */ async () => { if (!note.trim()) setNote(name + '使用指南历史回退'); setHistory(await adminCall<Omit<HelpRevision, 'document'>[]>('history')); setMessage('显示最近100个发布版本，完整历史保留在数据库') })}>查看发布历史</button></div>{history.map(/* 列出已发布的版本和可追溯时间，供预览或回退。 */ item => <div className="help-admin-history" key={item.id}><span>{item.createdAt && new Date(item.createdAt).toLocaleString() + ' · '}{item.note}{publishedId === item.id ? '（当前）' : ''}</span><button className="secondary" disabled={busy || editing || item.id === publishedId} onClick={/* 点击时，包装异步编辑操作，统一处理等待状态和错误。 */ () => void run(/* 在任务内执行，提交发布说明并发布已核对的帮助版本。 */ () => publish(item.id))}>回退到此版本</button></div>)}</details>
    </>}
  </section>
}
