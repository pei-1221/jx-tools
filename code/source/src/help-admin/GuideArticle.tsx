import { metricGroups, questionArticles, statisticsImageSizes } from '../statistics-guide/content'
import { useRef } from 'react'
import { cleaningExamples } from '../cleaning/guide-content'
import { guideImage, type Guide } from './guides'
import type { EditableArticle } from './model'

export type GuideZoom = { src: string; title: string }
type Props = {
  guide: Guide
  article: EditableArticle
  articles: EditableArticle[]
  images?: Record<string, string>
  choose: (id: string) => void
  onZoom: (image: GuideZoom) => void
}

type Step = EditableArticle['steps'][number]

function stepNumber(number: number) {
  const digits = '零一二三四五六七八九'
  if (number < 10) return digits[number]
  const tens = Math.floor(number / 10)
  return (tens === 1 ? '' : digits[tens]) + '十' + (number % 10 ? digits[number % 10] : '')
}

const metricOptions: Record<string,string> = {
  'metrics-uniqSelect':'metrics-uniq', 'metrics-basisSelect':'metrics-share',
  'metrics-numField':'metrics-ratio', 'metrics-denField':'metrics-ratio',
  'metrics-ytdRange':'metrics-ytd', 'metrics-rankBasis':'metrics-rank', 'metrics-rankOrder':'metrics-rank',
}

function StatisticsArticle({ article, articles, choose, images, onZoom }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const metrics = article.id === 'metrics'
  const workflow = article.id === 'monthly'
  const related = articles.filter(item => article.related.includes(item.id))
  const sections = new Map<string, Step[]>()
  for (const step of article.steps) {
    const title = metrics ? metricGroups[step.id] ?? '其他' : ''
    const list = sections.get(title) ?? []
    list.push(step)
    sections.set(title, list)
  }
  function photo(step: Step) {
    const src = guideImage('statistics', step.image, images)
    if (!src) return null
    const size = statisticsImageSizes[step.image]
    return <figure><button className="attendance-help-image" aria-label={'放大截图：'+step.title}
      onClick={()=>onZoom({src,title:step.title})}><img src={src} alt={step.title+'操作位置'}
      width={size?.[0]} height={size?.[1]} loading="lazy" /></button></figure>
  }
  let count = 0
  return <div className="statistics-handbook" ref={root}>
    {metrics && <div className="statistics-group-links" aria-label="跳到指标分组">
      {[...sections.keys()].map((title, i)=><button key={title} onClick={()=>{
        const heading = root.current?.querySelector<HTMLElement>('[data-metric-group="'+i+'"]')
        heading?.focus({preventScroll:true})
        heading?.scrollIntoView({block:'start'})
      }}>{title}</button>)}
    </div>}
    {(article.id === 'direct' || workflow) && <div className="statistics-guide-tools"><a href="statistics/help/monthly.xlsx" download="月度收支示例.xlsx">下载月度收支示例.xlsx</a></div>}
    {article.id === 'faq' ? article.steps.map((item, index)=>{
      const destination = articles.find(other=>other.id === questionArticles[item.id])
      return <details className="statistics-question" key={item.id} open={index===0}>
        <summary>{item.title}</summary><p>{item.text}</p>{photo(item)}
        {destination && <button className="secondary" onClick={()=>choose(destination.id)}>查看{destination.title}</button>}
      </details>
    }) : [...sections].map(([title, steps], groupIndex)=>{
      return <div className="statistics-step-group" key={title}>
        {metrics && <h3 className="statistics-group-title" data-metric-group={groupIndex} tabIndex={-1}>{title}</h3>}
        {steps.map((step,index)=>{
          const option = metrics && steps.some(parent=>parent.id === metricOptions[step.id])
          const Heading = metrics ? (option ? 'h5' : 'h4') : 'h3'
          const name = option ? step.title : stepNumber(++count)+'、'+step.title
          const [scenario,...instructions] = step.text.split('\n')
          const report = (workflow && index === steps.length-1) || (article.id==='export' && step.id==='export-sheet')
          return <section key={step.id} className={option?'statistics-step option':'statistics-step'}>
            <Heading>{name}</Heading>
            <p>{instructions.length ? <><strong>{scenario}</strong>{' '}{instructions.join('\n')}</> : step.text}</p>
            {photo(step)}
            {report && <div className="statistics-guide-tools"><a href="statistics/help/monthly-report.xlsx" download="月度收支示例-交叉统计.xlsx">下载实际导出的工作簿</a></div>}
          </section>
        })}
      </div>
    })}
    {article.result && <p className="attendance-help-result"><strong>完成检查</strong> {article.result}</p>}
    {related.length > 0 && <section><h3>相关问题</h3>{related.map(item=><button className="secondary" key={item.id} onClick={()=>choose(item.id)}>{item.title}</button>)}</section>}
  </div>
}

/** 后台、用户帮助和草稿预览共用正文、配图、相关问题与翻节顺序。 */
export function GuideArticle({ guide, article, articles, images, choose, onZoom }: Props) {
  const index = articles.findIndex(/* 在章节导航中找到当前文章。 */ item => item.id === article.id)
  const previous = articles[index - 1], next = articles[index + 1]
  const examples = guide === 'cleaning' ? cleaningExamples(article.id) : []
  if(guide==='statistics') return <StatisticsArticle key={article.id} {...{guide,article,articles,images,choose,onZoom}} />
  if(guide==='statisticsTour'){
    const step=article.steps[0], target=step.target??'file'
    return <><p>{step.text}</p><figure><button className="attendance-help-image" onClick={()=>onZoom({src:'statistics/help/target-'+target+'.png',title:article.title})}><img src={'statistics/help/target-'+target+'.png'} alt={article.title+'操作位置'}/></button></figure></>
  }
  return <>
    {examples.length > 0 && <div className="cleaning-example-links">{examples.map(/* 为本节示例文件生成下载链接。 */ file =>
      <a key={file.name} href={file.url} download={file.name}>下载{file.name}</a>)}</div>}
    <ol className="attendance-help-steps">{article.steps.map(/* 按原顺序展示各个步骤及对应配图。 */ (step, i) => {
      const src = guideImage(guide, step.image, images)
      return <li key={step.id}>
        <h3><b>{i + 1}</b>{step.title}</h3><p>{step.text}</p>
        {src && <figure>
          <button className="attendance-help-image" aria-label={'放大截图：' + step.title} onClick={/* 打开当前步骤配图的大图。 */ () => onZoom({ src, title: step.title })}>
            <img src={src} alt={step.title + '：操作配图'} loading="lazy" referrerPolicy="no-referrer" />
          </button><figcaption>{step.title} · 点击放大</figcaption>
        </figure>}
      </li>
    })}</ol>
    <p className="attendance-help-result"><strong>完成检查</strong> {article.result}</p>
    <section className="attendance-help-related"><h3>相关问题</h3>{article.related.map(/* 列出当前文章关联的问题。 */ id =>
      <button className="text-link" key={id} onClick={/* 切换到选择的相关问题。 */ () => choose(id)}>{articles.find(/* 解析相关问题的标题。 */ item => item.id === id)?.title}</button>)}</section>
    <footer>
      <button className="secondary" disabled={!previous} onClick={/* 打开上一节帮助。 */ () => choose(previous.id)}>上一节</button>
      <button className="secondary" disabled={!next} onClick={/* 打开下一节帮助。 */ () => choose(next.id)}>下一节{next && '：' + next.title}</button>
    </footer>
  </>
}
