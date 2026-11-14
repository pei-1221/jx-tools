export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export async function api<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    csrf?: string
    signal?: AbortSignal
  } = {},
): Promise<T> {
  if (!['http:', 'https:'].includes(location.protocol))
    throw new ApiError(
      503,
      '离线版不连接后台。请打开已启用管理服务的网站，或先保存反馈草稿。',
    )
  const response = await fetch('/api/' + path, {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers: {
      ...(options.body === undefined
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...(options.csrf ? { 'X-CSRF-Token': options.csrf } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal ?? AbortSignal.timeout(20_000),
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new ApiError(503, '当前站点尚未启用反馈管理服务。')
  const data: unknown = await response.json()
  if (
    response.status === 401 &&
    path.startsWith('admin/') &&
    !['admin/login', 'admin/session'].includes(path)
  ) {
    window.dispatchEvent(new Event('jx-admin-expired'))
  }
  if (!response.ok)
    throw new ApiError(
      response.status,
      data && typeof data === 'object' && 'error' in data
        ? String(data.error)
        : '请求失败，请重试。',
    )
  return data as T
}
export function downloadJson(value: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], {
      type: 'application/json;charset=utf-8',
    }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : '操作失败，请重试。'
