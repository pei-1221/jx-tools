export type HelpCategory = { id: string; title: string }
export type EditableStep = { id: string; title: string; text: string; image: string; target?: string }
export type EditableArticle = { id: string; categoryId: string; title: string; steps: EditableStep[]; result: string; related: string[] }
export type HelpDocument = { schema: 1; categories: HelpCategory[]; articles: EditableArticle[] }
export type HelpRevision = { id: string; createdAt: string; note: string; document: HelpDocument }
export type HelpState = { revision: number; draft: HelpDocument; publishedId: string | null }
export type PublishedHelp = { version: string; document: HelpDocument; images: Record<string, string> }
export const HELP_LIMITS = { categories: 32, articles: 300, steps: 40, bytes: 750_000, imageBytes: 1_048_576, imagePixels: 4_000_000 }
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/
/** 检查帮助数据是否为对象。 */
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('帮助内容结构不正确')
  return value as Record<string, unknown>
}
/** 校验文本字段及其长度。 */
function text(value: unknown, limit: number, label: string, empty = false): string {
  if (typeof value !== 'string' || value.length > limit || (!empty && !value.trim())) throw Error(`${label}为空或过长`)
  for (const char of value) if (char.charCodeAt(0) < 32 && ![9, 10, 13].includes(char.charCodeAt(0))) throw Error(`${label}含无效字符`)
  return value
}
/** 校验分类、问题或步骤标识符。 */
function id(value: unknown): string {
  if (typeof value !== 'string' || !identifier.test(value)) throw Error('内容标识不正确')
  return value
}
/** 检查列表类型与数量上限。 */
function list(value: unknown, max: number, min = 0): unknown[] {
  if (!Array.isArray(value) || value.length > max || value.length < min) throw Error('帮助项目数量超出限制')
  return value as unknown[]
}
/** 检查同一集合内的标识符是否重复。 */
function unique(ids: string[]) { if (new Set(ids).size !== ids.length) throw Error('内容标识重复') }
/** Both browser and server validate untrusted content; render text, never HTML. */
/** 校验帮助结构、相互引用、图片标识和规模限制。 */
export function validateHelp(value: unknown, builtins: ReadonlySet<string>): HelpDocument {
  const raw = record(value)
  if (raw.schema !== 1 || new TextEncoder().encode(JSON.stringify(value)).length > HELP_LIMITS.bytes) throw Error('帮助版本不支持或内容超过 750 KB')
  const categories = list(raw.categories, HELP_LIMITS.categories, 1).map(/* 校验每个分类的标识与标题长度，重建规范的分类记录。 */ item => { const c = record(item); return { id: id(c.id), title: text(c.title, 60, '分类名称') } })
  unique(categories.map(/* 转换 categories 中的每一项，取出标识。 */ c => c.id))
  const articles = list(raw.articles, HELP_LIMITS.articles, 1).map(/* 校验每篇问题的归属、字段和步骤结构。 */ item => {
    const a = record(item)
    const categoryId = id(a.categoryId)
    if (!categories.some(/* 检查是否存在满足“标识等于分类标识”的记录。 */ c => c.id === categoryId)) throw Error('问题所属分类不存在')
    const steps = list(a.steps, HELP_LIMITS.steps, 1).map(/* 逐项核验步骤的标识、标题、正文和配图信息。 */ item => {
      const s = record(item)
      const image = text(s.image, 100, '图片标识', true)
      if (image && !(image.startsWith('builtin:') && builtins.has(image.slice(8))) && !/^asset:[a-f0-9-]{36}$/.test(image)) throw Error('图片标识不正确')
      const target = s.target
      if (target !== undefined && (typeof target !== 'string' || !['file','source','fields','period','cross','export'].includes(target))) throw Error('指引控件无效')
      return { ...(typeof target === 'string' ? {target} : {}), id: id(s.id), title: text(s.title, 120, '步骤标题'), text: text(s.text, 6000, '步骤说明'), image }
    })
    unique(steps.map(/* 转换 steps 中的每一项，取出标识。 */ s => s.id))
    return { id: id(a.id), categoryId, title: text(a.title, 160, '问题标题'), steps, result: text(a.result, 2000, '完成检查', true), related: list(a.related, 20).map(id) }
  })
  unique(articles.map(/* 转换 articles 中的每一项，取出标识。 */ a => a.id))
  for (const a of articles) {
    unique(a.related)
    if (a.related.some(/* 相关问题必须存在且不能指向文章自身。 */ ref => ref === a.id || !articles.some(/* 检查是否存在满足“标识等于ref”的记录。 */ other => other.id === ref))) throw Error('相关问题不存在或指向自身')
  }
  const document: HelpDocument = { schema: 1, categories, articles }
  if (imageIds(document).length > 200) throw Error('图片最多使用 200 张上传配图')
  return document
}
/** 收集文档中实际引用的图片 ID。 */
export function imageIds(doc: HelpDocument) { return [...new Set(doc.articles.flatMap(/* 展开 articles 中的每一项，转换各项数据。 */ a => a.steps.map(/* 转换 steps 中的每一项，取出image。 */ s => s.image)).filter(/* 只收集已上传的自定义资源标识，内置图片另行解析。 */ x => x.startsWith('asset:')))] }
/** 调整指定条目在列表中的位置。 */
export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const next = [...items], target = index + direction
  if (target < 0 || target >= next.length) return next
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}
/** 删除问题并处理文档中相关引用。 */
export function removeArticle(doc: HelpDocument, articleId: string): HelpDocument {
  return { ...doc, articles: doc.articles.filter(/* 保留满足“标识不等于articleId”的记录。 */ a => a.id !== articleId).map(/* 移除问题后，清理其他文章中已失效的关联链接。 */ a => ({ ...a, related: a.related.filter(/* 保留满足“标识不等于articleId”的记录。 */ id => id !== articleId) })) }
}
