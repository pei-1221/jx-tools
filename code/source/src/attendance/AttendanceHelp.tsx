import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { builtinHelp, imageSource } from '../help-admin/builtin'
import { loadPublished } from '../help-admin/client'
import type { PublishedHelp } from '../help-admin/model'
import './attendance-help.css'

export function openAttendanceHelp() { window.dispatchEvent(new Event('jx-attendance-help')) }
export function AttendanceHelp() {
  const [published, setPublished] = useState<PublishedHelp | null>(null)
  const document = published?.document ?? builtinHelp
  const helpChapters = document.categories.map(c => c.title)
  const helpArticles = document.categories.flatMap((c, chapter) => document.articles.filter(a => a.categoryId === c.id).map(a => ({ ...a, chapter })))
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLElement>(null)
  const origin = useRef<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(helpArticles[0].id)
  const [query, setQuery] = useState('')
  const [zoom, setZoom] = useState<{ src: string; title: string }>()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const article = helpArticles.find(a => a.id === active) ?? helpArticles[0]
  const terms = query.trim().toLocaleLowerCase().split(/\s+/)
  const results = helpArticles.filter(a => terms.every(term => [a.title, a.result, ...a.steps.flatMap(s => [s.title, s.text])].join(' ').toLocaleLowerCase().includes(term)))
  const index = helpArticles.indexOf(article)
  useEffect(() => {
    const show = () => { origin.current = window.document.activeElement instanceof HTMLElement ? window.document.activeElement : null; setOpen(true); void loadPublished().then(setPublished).catch(() => { /* Keep the bundled/current readable copy when offline. */ }) }
    window.addEventListener('jx-attendance-help', show)
    return () => window.removeEventListener('jx-attendance-help', show)
  }, [])
  useEffect(() => { if (open && !dialog.current?.open) dialog.current?.showModal() }, [open])
  function close() { setZoom(undefined); dialog.current?.close(); setOpen(false); origin.current?.focus({ preventScroll: true }) }
  function choose(id: string) { setActive(id); body.current?.scrollTo({ top: 0 }); body.current?.focus({ preventScroll: true }) }

  function replay() {
    close()
    if (pathname === '/attendance') requestAnimationFrame(() => window.dispatchEvent(new Event('jx-attendance-tour')))
    else void navigate('/attendance?guide=attendance')
  }
  return createPortal(<dialog ref={dialog} className="attendance-help" aria-labelledby="attendance-help-title"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); if (zoom) setZoom(undefined); else close() }}
    onClose={() => { setOpen(false); setZoom(undefined) }}>
    {open && <div className="attendance-help-frame">
      <header inert={!!zoom}><div><span>帮助中心 / 考勤</span><h1 id="attendance-help-title">考勤使用帮助</h1></div><div className="attendance-help-actions"><button className="secondary" onClick={replay}>新手指引</button><button type="button" className="secondary attendance-help-close" aria-label="关闭使用帮助" title="关闭使用帮助" onClick={close}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div></header>
      <div className="attendance-help-layout" inert={!!zoom}>
        <aside><label className="attendance-help-search">搜索操作或问题<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="例如：休息日有打卡" /></label>
          {query.trim() && <section className="attendance-help-search-results" aria-label="搜索结果"><p role="status">{results.length ? `找到 ${results.length} 个问题` : '未找到匹配问题，可从下方目录查看'}</p>{results.map(a => <button key={a.id} onClick={() => choose(a.id)}>{a.title}</button>)}</section>}
          <nav aria-label="考勤帮助目录">{helpChapters.map((chapter, c) => <details key={document.categories[c].id} open={article.chapter === c}><summary>{c + 1} {chapter}</summary>{helpArticles.filter(a => a.chapter === c).map(a => <button key={a.id} aria-current={article.id === a.id ? 'page' : undefined} onClick={() => choose(a.id)}>{a.title}</button>)}</details>)}</nav>
        </aside>
        <article ref={body} tabIndex={-1} aria-labelledby="attendance-article-title"><h2 id="attendance-article-title">{article.title}</h2>
          <ol className="attendance-help-steps">{article.steps.map((step, n) => { const src = imageSource(step.image, published?.images); return <li key={step.id}><h3><b>{n + 1}</b>{step.title}</h3><p>{step.text}</p>{src && <figure><button className="attendance-help-image" aria-label={'放大截图：' + step.title} onClick={() => setZoom({ src, title: step.title })}><img src={src} alt={step.title + '：操作配图'} loading="lazy" referrerPolicy="no-referrer" /></button><figcaption>{step.title} · 点击放大</figcaption></figure>}</li> })}</ol>
          <p className="attendance-help-result"><strong>完成检查</strong> {article.result}</p>
          <section className="attendance-help-related"><h3>相关问题</h3>{article.related.map(id => <button className="text-link" key={id} onClick={() => choose(id)}>{helpArticles.find(a => a.id === id)?.title}</button>)}</section>
          <footer><button className="secondary" disabled={!index} onClick={() => choose(helpArticles[index - 1].id)}>上一节</button><button className="secondary" disabled={index === helpArticles.length - 1} onClick={() => choose(helpArticles[index + 1].id)}>下一节{helpArticles[index + 1] ? '：' + helpArticles[index + 1].title : ''}</button></footer>
        </article>
      </div>
      {zoom && <div className="attendance-help-zoom" role="region" aria-label="截图放大">
        <div className="attendance-help-zoom-toolbar"><button type="button" autoFocus className="secondary attendance-help-close" aria-label="关闭放大" title="关闭放大" onClick={() => setZoom(undefined)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div>
        <div className="attendance-help-zoom-image"><img src={zoom.src} alt={zoom.title} /></div>
      </div>}
    </div>}
  </dialog>, window.document.body)
}
