export const release = '0.41.0'
export const moduleNames: Record<string,string> = { attendance:'考勤核对', cleaning:'数据清洗', statistics:'数据统计', chart:'图表制作' }
let online = false
let device = ''
let flow = ''
let currentStage = 'visit'
/** 读取本机明确保存的统计授权。 */
export function usageConsent() { try { return localStorage.getItem('jx-usage-consent') === 'yes' } catch { return false } }
/** 记录授权变更，撤回时移除本机设备标识。 */
export function setUsageConsent(enabled:boolean) { try { localStorage.setItem('jx-usage-consent',enabled?'yes':'no'); if (!enabled) { localStorage.removeItem('jx-usage-device'); device='' } else { void initializeOperations() } } catch { /* Local storage denial must never block tools. */ } }
/** 取得当前反馈或统计对应的模块、阶段及版本。 */
export function context() { return { module: 'attendance', stage: currentStage, version: release } }
/** 通知页面打开反馈表单。 */
export function openFeedback(module = 'attendance') { window.dispatchEvent(new CustomEvent('jx-feedback', { detail: { ...context(), module, stage:module==='attendance'?currentStage:'visit' } })) }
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
/** 读取服务配置，按授权和可用状态准备统计。 */
export async function initializeOperations() {
  if (!['http:','https:'].includes(location.protocol)) return false
  try {
    const config = await api<{online:boolean}>('public/config')
    online = config.online
    if (online && usageConsent()) {
      // An installation identifier is approximate; private browsing/device changes create a new one.
      device = localStorage.getItem('jx-usage-device') ?? crypto.randomUUID()
      localStorage.setItem('jx-usage-device',device)
      if (!flow) flow = crypto.randomUUID()
      if (location.hash === '#/attendance') recordStage('visit')
    }
    return online
  } catch { online = false; return false }
}
/** 服务可用、用户已授权并取得设备及流程标识时，只上报操作阶段、耗时和固定错误码等统计字段。 */
function emit(stage:string, outcome:string, operation:string, started:number, flowId:string) {
  if (!online || !device || !flow || !usageConsent()) return
  const code = outcome === 'failure' ? ({import:'IMPORT_FAILED', rules:'RULES_FAILED',review:'REVIEW_FAILED',export:'EXPORT_FAILED'} as Record<string,string>)[stage] ?? '' : ''
  void api('public/events',{id:crypto.randomUUID(),module:'attendance',device,flow:flowId,operation,stage,outcome,version:release,source:'web',duration:Math.max(0,Math.round(performance.now()-started)),code}).catch(/* 上报失败时保留本地操作结果。 */ ()=>undefined)
}
/** 为一次操作建立统计标识。 */
export function startOperation(stage:string) {
  currentStage = stage
  if (!online || !device || !usageConsent()) return /* 没有授权或设备标识时返回空回调，避免采集操作。 */ () => undefined
  if (stage === 'import') flow = crypto.randomUUID()
  const id = crypto.randomUUID(), start = performance.now()
  const flowId = flow
  emit(stage,'start',id,start,flowId)
  let finished = false
  return /* 本次操作首次结束时上报其结果，重复调用不会重复计数。 */ (outcome:'success'|'failure'|'cancel') => { if (!finished) { finished = true; emit(stage,outcome,id,start,flowId) } }
}
/** 记录已到达的流程步骤。 */
export function recordStage(stage:string) { const done = startOperation(stage); done('success') }
/** 执行操作并在成功、失败或取消时记录对应结果。 */
export async function trackOperation<T>(stage:string, action:()=>Promise<T>):Promise<T> {
  const done = startOperation(stage)
  try { const result = await action(); done('success'); return result } catch (error) { done(error instanceof Error && (error.name === 'AbortError' || error.message === '操作已取消，原项目保持不变。') ? 'cancel':'failure'); throw error }
}
