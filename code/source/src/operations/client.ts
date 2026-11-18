export const release = '0.41.0'
export const moduleNames: Record<string,string> = { attendance:'考勤核对', cleaning:'数据清洗', statistics:'数据统计', chart:'图表制作' }
let online = false
let device = ''
let flow = ''
let currentStage = 'visit'
export function usageConsent() { try { return localStorage.getItem('jx-usage-consent') === 'yes' } catch { return false } }
export function setUsageConsent(enabled:boolean) { try { localStorage.setItem('jx-usage-consent',enabled?'yes':'no'); if (!enabled) { localStorage.removeItem('jx-usage-device'); device='' } else { void initializeOperations() } } catch { /* Local storage denial must never block tools. */ } }
export function context() { return { module: 'attendance', stage: currentStage, version: release } }
export function openFeedback(module = 'attendance') { window.dispatchEvent(new CustomEvent('jx-feedback', { detail: { ...context(), module, stage:module==='attendance'?currentStage:'visit' } })) }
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
function emit(stage:string, outcome:string, operation:string, started:number, flowId:string) {
  if (!online || !device || !flow || !usageConsent()) return
  const code = outcome === 'failure' ? ({import:'IMPORT_FAILED', rules:'RULES_FAILED',review:'REVIEW_FAILED',export:'EXPORT_FAILED'} as Record<string,string>)[stage] ?? '' : ''
  void api('public/events',{id:crypto.randomUUID(),module:'attendance',device,flow:flowId,operation,stage,outcome,version:release,source:'web',duration:Math.max(0,Math.round(performance.now()-started)),code}).catch(()=>undefined)
}
export function startOperation(stage:string) {
  currentStage = stage
  if (!online || !device || !usageConsent()) return () => undefined
  if (stage === 'import') flow = crypto.randomUUID()
  const id = crypto.randomUUID(), start = performance.now()
  const flowId = flow
  emit(stage,'start',id,start,flowId)
  let finished = false
  return (outcome:'success'|'failure'|'cancel') => { if (!finished) { finished = true; emit(stage,outcome,id,start,flowId) } }
}
export function recordStage(stage:string) { const done = startOperation(stage); done('success') }
export async function trackOperation<T>(stage:string, action:()=>Promise<T>):Promise<T> {
  const done = startOperation(stage)
  try { const result = await action(); done('success'); return result } catch (error) { done(error instanceof Error && (error.name === 'AbortError' || error.message === '操作已取消，原项目保持不变。') ? 'cancel':'failure'); throw error }
}
