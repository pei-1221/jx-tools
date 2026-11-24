import fs from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import { cleaningImageIds } from '../src/cleaning/guide-document.ts'
import { imageIds, validateHelp } from '../src/help-admin/model.ts'
import { readOfflineHelp } from '../src/help-admin/offline-help.ts'

/** 下载公开指南及文中引用的云图片，签名地址仅用于本次下载。 */
async function downloadGuide(endpoint, guide, builtins) {
  const url = new URL(endpoint)
  if (url.protocol !== 'https:') throw Error('发布接口必须使用 HTTPS')
  if (guide === 'cleaning') url.searchParams.set('guide', guide)
  const get = /* 带超时且禁止重定向地读取发布快照。 */ address => globalThis.fetch(address, { redirect: 'error', signal: globalThis.AbortSignal.timeout(20000) })
  const response = await get(url)
  if (guide === 'cleaning' && response.status === 404) {
    const info = await response.json()
    if (info.error === '尚未发布') return null
  }
  if (!response.ok) throw Error(guide + ' 发布接口返回 ' + response.status)
  const value = await response.json()
  // 单指南旧接口会忽略清洗参数，并返回考勤正文。
  if (guide === 'cleaning' && !value.guide) return null
  if ((value.guide ?? 'attendance') !== guide) throw Error('发布接口返回了其他模块')
  const doc = validateHelp(value.document, builtins)
  const images = {}
  for (const id of imageIds(doc)) {
    const src = new URL(value.images[id])
    if (src.protocol !== 'https:' || src.username || src.password || !/\.(tcb\.qcloud\.la|tencentcos\.cn|myqcloud\.com)$/.test(src.hostname)) throw Error('发布配图来源无效')
    const image = await get(src)
    if (!image.ok) throw Error('下载发布配图失败')
    images[id] = 'data:image/png;base64,' + Buffer.from(await image.arrayBuffer()).toString('base64')
  }
  return readOfflineHelp(JSON.stringify({ version: value.version, document: doc, images }), builtins)
}

/** 打包时按模块读取发布源，或读取明确指定的归档；接口异常时不得默默换成内置考勤。 */
export async function offlineGuideTags(options, endpoint) {
  const attendanceIds = new Set((await fs.readdir(new URL('../src/attendance/help-shots/', import.meta.url))).filter(/* 只收集内置考勤配图文件。 */ n => n.endsWith('.png')).map(/* 去掉图片扩展名生成资源标识。 */ n => n.slice(0, -4)))
  const tags = []
  for (const guide of ['attendance', 'cleaning']) {
    const ids = guide === 'attendance' ? attendanceIds : cleaningImageIds
    const file = options[guide === 'attendance' ? 'published-snapshot' : 'cleaning-snapshot']
    let snapshot
    if (file) {
      const value = JSON.parse(await fs.readFile(file, 'utf8'))
      if ((value.guide ?? 'attendance') !== guide) throw Error('快照模块不匹配')
      snapshot = readOfflineHelp(JSON.stringify(value), ids)
    } else if (guide === 'cleaning' && options['bundled-cleaning']) {
      continue
    } else if (endpoint) {
      snapshot = await downloadGuide(endpoint, guide, ids)
    } else {
      if (options['guide-trial'] || options['start-page']) throw Error('请提供两个模块的发布来源。尚未发布的清洗模块可指定 --bundled-cleaning')
      continue
    }
    if (snapshot) {
      const id = guide === 'attendance' ? 'jx-published-help' : 'jx-cleaning-published-help'
      tags.push('<script type="application/json" id="' + id + '">' + JSON.stringify(snapshot).replaceAll('<', '\\u003c') + '</script>')
    }
  }
  return tags.join('')
}
