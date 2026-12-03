import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { guides, type Guide } from '../help-admin/guides'
import type { HelpDocument } from '../help-admin/model'
import { refreshPublishedHelp, usePublishedHelp } from '../help-admin/published-help'
import { GuideArticle } from '../help-admin/GuideArticle'
import './attendance-help.css'

/** 从工具内打开指定帮助内容。 */
export function openAttendanceHelp(articleId?: string) { window.dispatchEvent(new CustomEvent('jx-attendance-help', { detail: articleId })) }
/** 从工作台打开账单跟做指南。 */
export function openCleaningGuide(articleId = 'open-statement') {
  window.dispatchEvent(new CustomEvent('jx-cleaning-help', { detail: typeof articleId === 'string' ? articleId : 'open-statement' }))
}
export function openStatisticsHelp(articleId = 'direct') { window.dispatchEvent(new CustomEvent('jx-statistics-help', {detail:articleId})) }
type GuidePreview = { guide: Guide; document: HelpDocument; images: Record<string, string>; article: string }
/** 用用户端阅读器查看尚待发布的完整指南。 */
export function previewGuide(draft: GuidePreview) {
  window.dispatchEvent(new CustomEvent('jx-guide-preview', { detail: draft }))
}
/** 使用统一的阅读器展示考勤帮助和本地清洗指南。 */
export function AttendanceHelp() {
  const [guide, setGuide] = useState<Guide>('attendance')
  const cleaning = guide === 'cleaning', statistics = guide === 'statistics'
  const published = usePublishedHelp(guide)
  const [draft, setDraft] = useState<GuidePreview>()
  const moduleName = guides[guide].name
  const content = draft?.document ?? published?.document ?? guides[guide].document
  const rosterHelp = guides.attendance.document.articles.find(article => article.id === 'roster')
  const includeRoster = guide === 'attendance' && !draft && import.meta.env.VITE_MEMBERSHIP_PREVIEW === '1' && rosterHelp &&
    content.categories.some(c => c.id === rosterHelp.categoryId) && !content.articles.some(a => a.id === rosterHelp.id)
  const document = includeRoster ? { ...content, articles: [...content.articles, rosterHelp] } : content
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
  useEffect(/* 同步组件与外部状态，注册事件监听。 */ () => {
    /** 根据打开请求定位帮助内容。 */
    const show = (event: Event) => {
      origin.current = window.document.activeElement instanceof HTMLElement ? window.document.activeElement : null
      const preview = event.type === 'jx-guide-preview' ? (event as CustomEvent<GuidePreview>).detail : undefined
      const module = preview?.guide ?? (event.type === 'jx-cleaning-help' ? 'cleaning' : event.type === 'jx-statistics-help' ? 'statistics' : 'attendance')
      setDraft(preview)
      setGuide(module)
      setZoom(undefined)
      const articleId = preview ? preview.article : (event as CustomEvent<string>).detail
      if (articleId) {
        setActive(articleId)
        setQuery('')
      }
      setOpen(true)
      body.current?.scrollTo({ top: 0 })
      if (!preview) void refreshPublishedHelp(module)
    }
    window.addEventListener('jx-attendance-help', show)
    window.addEventListener('jx-cleaning-help', show)
    window.addEventListener('jx-statistics-help', show)
    window.addEventListener('jx-guide-preview', show)
    return /* 关闭帮助时解绑两个模块的事件。 */ () => {
      window.removeEventListener('jx-attendance-help', show)
      window.removeEventListener('jx-cleaning-help', show)
      window.removeEventListener('jx-statistics-help', show)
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
    if (pathname === '/' + guide) requestAnimationFrame(/* 等帮助弹窗退出后启动对应指引。 */ () => window.dispatchEvent(new Event('jx-' + guide + '-tour')))
    else void navigate('/' + guide + '?guide=' + guide)
  }
  return createPortal(<dialog ref={dialog} className={cleaning ? "attendance-help cleaning-guide" : "attendance-help"} aria-labelledby="attendance-help-title"
    onCancel={/* 取消时，更新zoom，关闭帮助并回到原操作位置。 */ event => { event.preventDefault(); event.stopPropagation(); if (zoom) setZoom(undefined); else close() }}
    onClose={/* 窗口关闭后，更新展开状态为假，更新zoom。 */ () => { setOpen(false); setZoom(undefined) }}>
    {open && <div className="attendance-help-frame">
      <header inert={!!zoom}><div><span>{draft ? '草稿预览' : '帮助中心'} / {moduleName}</span><h1 id="attendance-help-title">{guide === 'attendance' ? '考勤使用帮助' : moduleName + '使用指南'}</h1></div><div className="attendance-help-actions">{!draft && <button className="secondary" onClick={replay}>新手指引</button>}<button type="button" className="secondary attendance-help-close" aria-label="关闭使用帮助" title="关闭使用帮助" onClick={close}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div></header>
      <div className="attendance-help-layout" inert={!!zoom}>
        <aside><label className="attendance-help-search">搜索操作或问题<input type="search" value={query} onChange={/* 输入或选择改变时，更新query。 */ e => setQuery(e.target.value)} placeholder={statistics ? '例如：显示期间、累计金额' : cleaning ? '例如：筛选、合计' : '例如：休息日有打卡'} /></label>
          {query.trim() && <section className="attendance-help-search-results" aria-label="搜索结果"><p role="status">{results.length ? `找到 ${results.length} 个问题` : '未找到匹配问题，可从下方目录查看'}</p>{results.map(/* 转换 results 中的每一项，生成操作按钮。 */ a => <button key={a.id} onClick={/* 点击时，切换到所选问题。 */ () => choose(a.id)}>{a.title}</button>)}</section>}
          <nav aria-label={moduleName + '帮助目录'}>{statistics ? document.categories.map((category, index) => {
            const entries = helpArticles.filter(item => item.chapter === index)
            if (!entries.length) return null
            if (entries.length === 1) return <button className="statistics-nav-category" key={category.id} aria-current={article.id === entries[0].id ? 'page' : undefined} onClick={()=>choose(entries[0].id)}>{category.title}</button>
            return <details className="statistics-nav-category" name="statistics-sections" key={category.id} open={article.chapter === index}>
              <summary>{category.title}</summary>{entries.map(item=><button key={item.id} aria-current={article.id === item.id?'page':undefined} onClick={()=>choose(item.id)}>{item.title}</button>)}
            </details>
          }) : helpChapters.map(/* 转换 helpChapters 中的每一项，生成可展开的明细。 */ (chapter, c) => <details key={document.categories[c].id} open={article.chapter === c}><summary>{c+1} {chapter}</summary>{helpArticles.filter(/* 保留满足“chapter等于c”的记录。 */ a => a.chapter === c).map(/* 展示本章节可阅读的问题并标明当前打开项。 */ a => <button key={a.id} aria-current={article.id === a.id ? 'page' : undefined} onClick={/* 点击时，切换到所选问题。 */ () => choose(a.id)}>{a.title}</button>)}</details>)}</nav>
        </aside>
        <article ref={body} tabIndex={-1} aria-labelledby="attendance-article-title"><h2 id="attendance-article-title">{article.title}</h2>
          <GuideArticle key={guide + article.id} guide={guide} article={article} articles={helpArticles} images={draft?.images ?? published?.images} choose={choose} onZoom={setZoom} />
        </article>
      </div>
      {zoom && <div className="attendance-help-zoom" role="region" aria-label="截图放大">
        <div className="attendance-help-zoom-toolbar"><button type="button" autoFocus className="secondary attendance-help-close" aria-label="关闭放大" title="关闭放大" onClick={/* 点击时，更新zoom。 */ () => setZoom(undefined)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div>
        <div className="attendance-help-zoom-image"><img src={zoom.src} alt={zoom.title} /></div>
      </div>}
    </div>}
  </dialog>, window.document.body)
}
