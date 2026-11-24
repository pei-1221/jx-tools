import { useSyncExternalStore } from 'react'
import { loadPublished } from './client'
import { addScenarioChapter, builtinImageIds } from './builtin'
import { readOfflineHelp } from './offline-help'
import type { Guide } from './guides'
import type { PublishedHelp } from './model'

// 快照仅属于单文件离线预览；网站仍通过原来的公开读取接口取得帮助。
const embeddedHelp = document.getElementById('jx-published-help')?.textContent
let latest: PublishedHelp | null = embeddedHelp ? readOfflineHelp(embeddedHelp, builtinImageIds) : null
if (latest) latest = { ...latest, document: addScenarioChapter(latest.document) }
const cached: Record<Guide, PublishedHelp | null> = { attendance: latest, cleaning: null }
const pending: Partial<Record<Guide, Promise<void>>> = {}
const listeners = new Set<() => void>()

/** 让帮助目录和文章阅读器同时收到新版本。 */
function subscribe(listener: () => void) {
  listeners.add(listener)
  return /* 组件离开时停止接收更新。 */ () => { listeners.delete(listener) }
}

/** 订阅两个帮助入口共用的已发布版本。 */
export function usePublishedHelp(guide: Guide = 'attendance') {
  return useSyncExternalStore(subscribe, () => cached[guide])
}

/** 合并并发读取，离线或配图缺失时继续使用最近一次完整版本。 */
export function refreshPublishedHelp(guide: Guide = 'attendance') {
  if (guide === 'attendance' && embeddedHelp) return Promise.resolve()
  pending[guide] ??= loadPublished(guide).then(/* 通过完整性校验后同时替换目录和正文。 */ result => {
    if (result) {
      cached[guide] = result
      for (const notify of listeners) notify()
    }
  }).catch(/* 请求失败时保留本次会话已读版本。 */ () => undefined)
    .finally(/* 下次进入帮助时重新检查发布版本。 */ () => { delete pending[guide] })
  return pending[guide]
}
