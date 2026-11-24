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

/** 后台、用户帮助和草稿预览共用正文、配图、相关问题与翻节顺序。 */
export function GuideArticle({ guide, article, articles, images, choose, onZoom }: Props) {
  const index = articles.findIndex(/* 在章节导航中找到当前文章。 */ item => item.id === article.id)
  const previous = articles[index - 1], next = articles[index + 1]
  const examples = guide === 'cleaning' ? cleaningExamples(article.id) : []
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
