export { cleaningGuide } from './guide-document'
const assets = import.meta.glob<string>('./help-shots/*.jpg', { eager: true, import: 'default', query: '?inline' })
export const cleaningGuideImages: Record<string, string> = Object.fromEntries(
  Object.entries(assets).map(/* 按图片文件名索引内置配图。 */ ([path, url]) => [path.split('/').pop()!.replace(/\.jpg$/, ''), url])
)
const workbooks = import.meta.glob<string>('../../docs/examples/指南示例/*.xlsx', { eager: true, import: 'default', query: '?url&inline' })
const examples = Object.fromEntries(Object.entries(workbooks).map(/* 按文件名索引示例工作簿。 */ ([path, url]) => [path.split('/').pop()!, url]))
const exampleByArticle: Record<string, string[]> = {
  'open-statement': ['银行流水示例'], 'filter-sort': ['银行流水示例'], 'remove-rows': ['银行流水示例'],
  'total-types': ['银行流水示例'], 'replace-cell': ['收支明细示例'], numbers: ['收支明细示例'],
  'fill-required': ['名册示例'], spaces: ['名册示例'], characters: ['名册示例'], contacts: ['名册示例'],
  dates: ['工具速查示例'], 'split-merge': ['工具速查示例'], duplicates: ['工具速查示例'],
  columns: ['工具速查示例'], formula: ['工具速查示例'], grouping: ['银行流水示例'],
  'join-tables': ['银行流水示例', '次月流水示例', '工具速查示例'],
}
/** 提供可离线下载的同款演示工作簿。 */
export function cleaningExamples(id: string) {
  return (exampleByArticle[id] ?? []).map(/* 将本章节的示例转换为下载入口。 */ name => ({ name: name + '.xlsx', url: examples[name + '.xlsx'] }))
}

