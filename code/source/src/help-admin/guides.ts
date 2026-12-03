import { cleaningGuide, cleaningImageIds } from '../cleaning/guide-document'
import { cleaningGuideImages } from '../cleaning/guide-content'
import { builtinHelp, builtinImageIds, imageSource } from './builtin'

import { statisticsGuide, statisticsImageIds, statisticsTour } from '../statistics-guide/content'
export type Guide = 'attendance' | 'cleaning' | 'statistics' | 'statisticsTour'
export const guides = {
  statistics: {name:'数据统计', document:statisticsGuide, imageIds:statisticsImageIds},
  statisticsTour: {name:'统计新手指引', document:statisticsTour, imageIds:statisticsImageIds},
  attendance: { name: '考勤', document: builtinHelp, imageIds: builtinImageIds },
  cleaning: { name: '数据清洗', document: cleaningGuide, imageIds: cleaningImageIds },
}

/** 按指南解析内置截图，已上传的截图按当前版本返回的地址读取。 */
export function guideImage(guide: Guide, id: string, uploads?: Record<string, string>) {
  if ((guide === 'statistics' || guide === 'statisticsTour') && id.startsWith('builtin:') && statisticsImageIds.has(id.slice(8))) return 'statistics/help/' + id.slice(8) + (id.startsWith("builtin:book-") ? ".jpg" : ".png")
  return guide === 'cleaning' && id.startsWith('builtin:') ? cleaningGuideImages[id.slice(8)] : imageSource(id, uploads)
}
