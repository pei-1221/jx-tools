import { cleaningGuide, cleaningImageIds } from '../cleaning/guide-document'
import { cleaningGuideImages } from '../cleaning/guide-content'
import { builtinHelp, builtinImageIds, imageSource } from './builtin'

export type Guide = 'attendance' | 'cleaning'
export const guides = {
  attendance: { name: '考勤', document: builtinHelp, imageIds: builtinImageIds },
  cleaning: { name: '数据清洗', document: cleaningGuide, imageIds: cleaningImageIds },
}

/** 按指南解析内置截图，已上传的截图按当前版本返回的地址读取。 */
export function guideImage(guide: Guide, id: string, uploads?: Record<string, string>) {
  return guide === 'cleaning' && id.startsWith('builtin:') ? cleaningGuideImages[id.slice(8)] : imageSource(id, uploads)
}
