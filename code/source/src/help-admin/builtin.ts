import { helpArticles, helpChapters } from '../attendance/help-content'
import type { HelpDocument } from './model'
export const builtinImages = import.meta.glob<string>('../attendance/help-shots/*.png', { eager: true, query: '?inline', import: 'default' })
export const builtinImageIds = new Set(Object.keys(builtinImages).map(path => path.split('/').pop()!.replace(/\.png$/, '')))
export const builtinHelp: HelpDocument = {
  schema: 1,
  categories: helpChapters.map((title, n) => ({ id: `chapter-${n}`, title })),
  articles: helpArticles.map(a => ({ id: a.id, categoryId: `chapter-${a.chapter}`, title: a.title, result: a.result, related: a.related,
    steps: a.steps.map((s, n) => ({ id: `${a.id}-${n}`, title: s.title, text: s.text, image: s.shot ? `builtin:${s.shot}` : '' })) })),
}
export function imageSource(id: string, uploaded: Record<string, string> = {}): string | undefined {
  return id.startsWith('builtin:') ? builtinImages[`../attendance/help-shots/${id.slice(8)}.png`] : uploaded[id]
}
