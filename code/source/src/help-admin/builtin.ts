import { helpArticles, helpChapters } from '../attendance/help-content'
import type { HelpDocument } from './model'
export const builtinImages = import.meta.glob<string>('../attendance/help-shots/*.png', { eager: true, query: '?inline', import: 'default' })
export const builtinImageIds = new Set(Object.keys(builtinImages).map(/* 用内置 PNG 文件名生成可识别的帮助图片标识清单。 */ path => path.split('/').pop()!.replace(/\.png$/, '')))
export const builtinHelp: HelpDocument = {
  schema: 1,
  categories: helpChapters.map(/* 转换 helpChapters 中的每一项，组装包含标识、标题的记录。 */ (title, n) => ({ id: `chapter-${n}`, title })),
  articles: helpArticles.map(/* 转换 helpArticles 中的每一项，组装包含标识、分类标识、标题的记录。 */ a => ({ id: a.id, categoryId: `chapter-${a.chapter}`, title: a.title, result: a.result, related: a.related,
    steps: a.steps.map(/* 转换 steps 中的每一项，组装包含标识、标题、文本的记录。 */ (s, n) => ({ id: `${a.id}-${n}`, title: s.title, text: s.text, image: s.shot ? `builtin:${s.shot}` : '' })) })),
}
/** 为内置截图或上传图片取得可展示的地址。 */
export function imageSource(id: string, uploaded: Record<string, string> = {}): string | undefined {
  return id.startsWith('builtin:') ? builtinImages[`../attendance/help-shots/${id.slice(8)}.png`] : uploaded[id]
}
