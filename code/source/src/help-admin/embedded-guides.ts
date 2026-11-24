import { addScenarioChapter, builtinImageIds } from './builtin'
import { cleaningImageIds } from '../cleaning/guide-document'
import { readOfflineHelp } from './offline-help'
import type { Guide } from './guides'

/** 用户站与验收后台从同一段离线数据取目录、原文及配图。 */
export function embeddedGuide(guide: Guide) {
  const id = guide === 'attendance' ? 'jx-published-help' : 'jx-cleaning-published-help'
  const json = document.getElementById(id)?.textContent
  if (!json) return null
  const snapshot = readOfflineHelp(json, guide === 'attendance' ? builtinImageIds : cleaningImageIds)
  // 11 月 20 日验收包在这个八章快照后追加了已验收的场景章。
  if (guide === 'attendance' && snapshot.version === '613ab551-4c46-4f35-9743-bb0e7a957888') {
    snapshot.document = addScenarioChapter(snapshot.document)
  }
  return snapshot
}
