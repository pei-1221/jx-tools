export const moduleNames: Record<string,string> = { attendance:'考勤核对', cleaning:'数据清洗', statistics:'数据统计', chart:'图表制作' }
/** 以同源凭据发起接口请求；写操作可带防伪令牌，服务错误转为带状态码的异常。 */
export async function api<T>(path: string, body?: unknown, csrf?: string): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api/' + path, { method:body === undefined ? 'GET':'POST', credentials:'same-origin', headers:body === undefined ? {} : { 'Content-Type':'application/json', ...(csrf ? {'X-CSRF-Token':csrf}: {}) }, ...(body === undefined ? {} : {body:JSON.stringify(body)}), signal:AbortSignal.timeout(8000) })
  } catch { throw new Error('暂时连接不上服务，请稍后重试。') }
  let result: { error?: string }
  try { result = await response.json() as { error?: string } }
  catch { throw new Error('服务尚未接入或暂时不可用，请稍后重试。') }
  if (!response.ok) throw Object.assign(new Error(result.error ?? '服务暂时不可用'), { status: response.status })
  return result as T
}
/** 清除停用统计功能遗留的本机标识及授权，保留用户项目和其他设置。 */
export function clearLegacyUsageSettings() {
  try {
    localStorage.removeItem('jx-usage-consent')
    localStorage.removeItem('jx-usage-device')
  } catch { /* 存储不可用时仍可使用工具。 */ }
}
