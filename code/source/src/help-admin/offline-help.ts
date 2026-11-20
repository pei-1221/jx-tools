import { imageIds, validateHelp, type PublishedHelp } from './model.ts'

/** 离线包保留已发布目录及全文，只从包内读取配图，避免临时图片地址失效。 */
export function readOfflineHelp(json: string, builtins: ReadonlySet<string>): PublishedHelp {
  const value = JSON.parse(json) as PublishedHelp
  const document = validateHelp(value.document, builtins)
  if (typeof value.version !== 'string' || !/^[a-f0-9-]{36}$/.test(value.version)) throw Error('离线帮助版本无效')
  const images: Record<string, string> = {}
  for (const id of imageIds(document)) {
    const image = value.images?.[id]
    if (typeof image !== 'string' || !image.startsWith('data:image/png;base64,iVBORw0KGgo')) throw Error('离线包缺少已发布的帮助配图')
    images[id] = image
  }
  return { version: value.version, document, images }
}
