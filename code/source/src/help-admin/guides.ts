import { cleaningGuide, cleaningImageIds } from '../cleaning/guide-document'
import { cleaningGuideImages } from '../cleaning/guide-content'
import { builtinHelp, builtinImageIds, imageSource } from './builtin'
import type { HelpDocument } from './model'

export type Guide = 'attendance' | 'cleaning'
export const guides = {
  attendance: { name: '考勤', document: builtinHelp, imageIds: builtinImageIds },
  cleaning: { name: '数据清洗', document: cleaningGuide, imageIds: cleaningImageIds },
}

/** 旧发布快照沿用管理员正文、顺序和自定义章节，只补同章中缺少的排班问题。 */
export function publicGuideDocument(guide: Guide, published?: HelpDocument): HelpDocument {
  if (!published) return guides[guide].document
  if (guide !== 'attendance' || import.meta.env.VITE_MEMBERSHIP_PREVIEW !== '1') return published
  const categoryIds = new Set(published.categories.map(category => category.id))
  const articleIds = new Set(published.articles.map(article => article.id))
  const additions = builtinHelp.articles.filter(article =>
    ['roster', 'roster-transfer', 'roster-plans'].includes(article.id) &&
    categoryIds.has(article.categoryId) && !articleIds.has(article.id))
  if (!additions.length) return published
  for (const article of additions) articleIds.add(article.id)
  return { ...published, articles: [...published.articles, ...additions.map(article =>
    ({ ...article, related: article.related.filter(id => articleIds.has(id)) }))] }
}

/** 按指南解析内置截图，已上传的截图按当前版本返回的地址读取。 */
export function guideImage(guide: Guide, id: string, uploads?: Record<string, string>) {
  return guide === 'cleaning' && id.startsWith('builtin:') ? cleaningGuideImages[id.slice(8)] : imageSource(id, uploads)
}
