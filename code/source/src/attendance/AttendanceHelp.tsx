import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { guides, guideImage, type Guide } from '../help-admin/guides'
import type { HelpDocument } from '../help-admin/model'
import { refreshPublishedHelp, usePublishedHelp } from '../help-admin/published-help'
import { cleaningExamples } from '../cleaning/guide-content'
import './attendance-help.css'

/** 从工具内打开指定帮助内容。 */
export function openAttendanceHelp(articleId?: string) { window.dispatchEvent(new CustomEvent('jx-attendance-help', { detail: articleId })) }
/** 从工作台打开账单跟做指南。 */
export function openCleaningGuide(articleId = 'open-statement') {
  window.dispatchEvent(new CustomEvent('jx-cleaning-help', { detail: typeof articleId === 'string' ? articleId : 'open-statement' }))
}
type GuidePreview = { guide: Guide; document: HelpDocument; images: Record<string, string>; article: string }
/** 用用户端阅读器查看尚待发布的完整指南。 */
export function previewGuide(draft: GuidePreview) {
  window.dispatchEvent(new CustomEvent('jx-guide-preview', { detail: draft }))
}
/** 使用统一的阅读器展示考勤帮助和本地清洗指南。 */
export function AttendanceHelp() {
  const [cleaning, setCleaning] = useState(false)
  const guide = cleaning ? 'cleaning' : 'attendance'
  const published = usePublishedHelp(guide)
  const [draft, setDraft] = useState<GuidePreview>()
  const moduleName = cleaning ? '数据清洗' : '考勤'
  const document = draft?.document ?? published?.document ?? guides[guide].document
  const helpChapters = document.categories.map(/* 转换 categories 中的每一项，取出标题。 */ c => c.title)
  const helpArticles = document.categories.flatMap(/* 展开 categories 中的每一项，转换各项数据。 */ (c, chapter) => document.articles.filter(/* 保留满足“分类标识等于标识”的记录。 */ a => a.categoryId === c.id).map(/* 给属于该分类的问题补上对应章节，方便按章浏览。 */ a => ({ ...a, chapter })))
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLElement>(null)
  const origin = useRef<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(helpArticles[0].id)
  const [query, setQuery] = useState('')
  const [zoom, setZoom] = useState<{ src: string; title: string }>()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const article = helpArticles.find(/* 根据当前问题标识定位正文，标识无效时回到首条帮助。 */ a => a.id === active) ?? helpArticles[0]
  const terms = query.trim().toLocaleLowerCase().split(/\s+/)
  const results = helpArticles.filter(/* 仅保留对全部搜索词均有匹配的文章。 */ a => terms.every(/* 检查每项是否满足“检查是否包含指定值”的记录。 */ term => [a.title, a.result, ...a.steps.flatMap(/* 把每个操作步骤的标题与正文都纳入搜索范围。 */ s => [s.title, s.text])].join(' ').toLocaleLowerCase().includes(term)))
  const index = helpArticles.indexOf(article)
  useEffect(/* 同步组件与外部状态，注册事件监听。 */ () => {
    /** 根据打开请求定位帮助内容。 */
    const show = (event: Event) => {
      origin.current = window.document.activeElement instanceof HTMLElement ? window.document.activeElement : null
      const preview = event.type === 'jx-guide-preview' ? (event as CustomEvent<GuidePreview>).detail : undefined
      const showCleaning = preview ? preview.guide === 'cleaning' : event.type === 'jx-cleaning-help'
      setDraft(preview)
      setCleaning(showCleaning)
      setZoom(undefined)
      const articleId = preview ? preview.article : (event as CustomEvent<string>).detail
      if (articleId) {
        setActive(articleId)
        setQuery('')
      }
      setOpen(true)
      body.current?.scrollTo({ top: 0 })
      if (!preview) void refreshPublishedHelp(showCleaning ? 'cleaning' : 'attendance')
    }
    window.addEventListener('jx-attendance-help', show)
    window.addEventListener('jx-cleaning-help', show)
    window.addEventListener('jx-guide-preview', show)
    return () => {
      window.removeEventListener('jx-attendance-help', show)
      window.removeEventListener('jx-cleaning-help', show)
      window.removeEventListener('jx-guide-preview', show)
    }
  }, [])
  useEffect(/* 同步组件与外部状态，打开模态窗口。 */ () => { if (open && !dialog.current?.open) dialog.current?.showModal() }, [open])
  /** 关闭帮助并回到原操作位置。 */
  function close() { setZoom(undefined); dialog.current?.close(); setOpen(false); origin.current?.focus({ preventScroll: true }) }
  /** 切换到所选问题。 */
  function choose(id: string) { setActive(id); body.current?.scrollTo({ top: 0 }); body.current?.focus({ preventScroll: true }) }

  /** 重新启动新手指引。 */
  function replay() {
    close()
    if (pathname === '/attendance') requestAnimationFrame(/* 进入考勤页后再触发新手引导，确保目标页面已挂载。 */ () => window.dispatchEvent(new Event('jx-attendance-tour')))
    else void navigate('/attendance?guide=attendance')
  }
  return createPortal(<dialog ref={dialog} className={cleaning ? "attendance-help cleaning-guide" : "attendance-help"} aria-labelledby="attendance-help-title"
    onCancel={/* 取消时，更新zoom，关闭帮助并回到原操作位置。 */ event => { event.preventDefault(); event.stopPropagation(); if (zoom) setZoom(undefined); else close() }}
    onClose={/* 窗口关闭后，更新展开状态为假，更新zoom。 */ () => { setOpen(false); setZoom(undefined) }}>
    {open && <div className="attendance-help-frame">
      <header inert={!!zoom}><div><span>{draft ? '草稿预览' : '帮助中心'} / {moduleName}</span><h1 id="attendance-help-title">{cleaning ? '数据清洗使用指南' : '考勤使用帮助'}</h1></div><div className="attendance-help-actions">{!cleaning && !draft && <button className="secondary" onClick={replay}>新手指引</button>}<button type="button" className="secondary attendance-help-close" aria-label="关闭使用帮助" title="关闭使用帮助" onClick={close}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div></header>
      <div className="attendance-help-layout" inert={!!zoom}>
        <aside><label className="attendance-help-search">搜索操作或问题<input type="search" value={query} onChange={/* 输入或选择改变时，更新query。 */ e => setQuery(e.target.value)} placeholder={cleaning ? '例如：筛选、合计' : '例如：休息日有打卡'} /></label>
          {query.trim() && <section className="attendance-help-search-results" aria-label="搜索结果"><p role="status">{results.length ? `找到 ${results.length} 个问题` : '未找到匹配问题，可从下方目录查看'}</p>{results.map(/* 转换 results 中的每一项，生成操作按钮。 */ a => <button key={a.id} onClick={/* 点击时，切换到所选问题。 */ () => choose(a.id)}>{a.title}</button>)}</section>}
          <nav aria-label={moduleName + '帮助目录'}>{helpChapters.map(/* 转换 helpChapters 中的每一项，生成可展开的明细。 */ (chapter, c) => <details key={document.categories[c].id} open={article.chapter === c}><summary>{c + 1} {chapter}</summary>{helpArticles.filter(/* 保留满足“chapter等于c”的记录。 */ a => a.chapter === c).map(/* 展示本章节可阅读的问题并标明当前打开项。 */ a => <button key={a.id} aria-current={article.id === a.id ? 'page' : undefined} onClick={/* 点击时，切换到所选问题。 */ () => choose(a.id)}>{a.title}</button>)}</details>)}</nav>
        </aside>
        <article ref={body} tabIndex={-1} aria-labelledby="attendance-article-title"><h2 id="attendance-article-title">{article.title}</h2>
          {cleaning && cleaningExamples(article.id).length > 0 && <div className="cleaning-example-links">{cleaningExamples(article.id).map(file => <a key={file.name} href={file.url} download={file.name}>下载{file.name}</a>)}</div>}
          <ol className="attendance-help-steps">{article.steps.map(/* 转换 steps 中的每一项，为内置截图或上传图片取得可展示的地址。 */ (step, n) => { const src = guideImage(guide, step.image, draft?.images ?? published?.images); return <li key={step.id}><h3><b>{n + 1}</b>{step.title}</h3><p>{step.text}</p>{src && <figure><button className="attendance-help-image" aria-label={'放大截图：' + step.title} onClick={/* 点击时，更新zoom。 */ () => setZoom({ src, title: step.title })}><img src={src} alt={step.title + '：操作配图'} loading="lazy" referrerPolicy="no-referrer" /></button><figcaption>{step.title} · 点击放大</figcaption></figure>}</li> })}</ol>
          <p className="attendance-help-result"><strong>完成检查</strong> {article.result}</p>
          <section className="attendance-help-related"><h3>相关问题</h3>{article.related.map(/* 转换 related 中的每一项，生成操作按钮。 */ id => <button className="text-link" key={id} onClick={/* 点击时，切换到所选问题。 */ () => choose(id)}>{helpArticles.find(/* 查找首个满足“标识等于标识”的记录。 */ a => a.id === id)?.title}</button>)}</section>
          <footer><button className="secondary" disabled={!index} onClick={/* 点击时，切换到所选问题。 */ () => choose(helpArticles[index - 1].id)}>上一节</button><button className="secondary" disabled={index === helpArticles.length - 1} onClick={/* 点击时，切换到所选问题。 */ () => choose(helpArticles[index + 1].id)}>下一节{helpArticles[index + 1] ? '：' + helpArticles[index + 1].title : ''}</button></footer>
        </article>
      </div>
      {zoom && <div className="attendance-help-zoom" role="region" aria-label="截图放大">
        <div className="attendance-help-zoom-toolbar"><button type="button" autoFocus className="secondary attendance-help-close" aria-label="关闭放大" title="关闭放大" onClick={/* 点击时，更新zoom。 */ () => setZoom(undefined)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div>
        <div className="attendance-help-zoom-image"><img src={zoom.src} alt={zoom.title} /></div>
      </div>}
    </div>}
  </dialog>, window.document.body)
}
