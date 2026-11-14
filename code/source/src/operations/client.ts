import { releaseVersion } from './contracts.ts'
import type { UsageEvent } from './contracts.ts'

type Transport = {
  online: () => boolean
  send: (
    body: { consent: true; events: UsageEvent[] },
    signal: AbortSignal,
  ) => Promise<void>
}
/** Only bounded events are queued in memory; no workbook, exception text, or visitor identifier. */
export class TelemetryClient {
  private consent = false
  private generation = 0
  private queue: UsageEvent[] = []
  private pending?: AbortController
  private transport: Transport
  constructor(transport: Transport) {
    this.transport = transport
  }
  setConsent(value: boolean) {
    if (value !== this.consent) this.generation++
    this.consent = value
    if (!value) {
      this.queue = []
      this.pending?.abort()
    }
  }
  capture() {
    return this.consent && this.transport.online() ? this.generation : undefined
  }
  unchanged(generation: number | undefined) {
    return (
      generation !== undefined && this.consent && generation === this.generation
    )
  }
  record(event: UsageEvent) {
    if (this.consent && this.transport.online() && this.queue.length < 100)
      this.queue.push(event)
  }
  async flush() {
    if (
      !this.consent ||
      !this.transport.online() ||
      this.pending ||
      !this.queue.length
    )
      return
    const controller = new AbortController(),
      batch = this.queue.splice(0, 20)
    this.pending = controller
    try {
      await this.transport.send(
        { consent: true, events: batch },
        controller.signal,
      )
    } catch {
      if (this.consent && !controller.signal.aborted)
        this.queue = [...batch, ...this.queue].slice(0, 100)
    } finally {
      this.pending = undefined
    }
  }
}
export const telemetry = new TelemetryClient({
  online: () =>
    typeof location !== 'undefined' &&
    ['http:', 'https:'].includes(location.protocol) &&
    navigator.onLine,
  send: async (body, signal) => {
    const result = await fetch('/api/usage', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    })
    if (!result.ok) throw Error('统计服务暂不可用')
  },
})
export function currentModule(): UsageEvent['module'] {
  const route =
    typeof location === 'undefined'
      ? ''
      : location.hash.split('?')[0].replace(/^#\//, '')
  return ['attendance', 'cleaning', 'statistics', 'chart'].includes(route)
    ? (route as UsageEvent['module'])
    : 'general'
}
export function track(
  operation: UsageEvent['operation'],
  result: UsageEvent['result'] = 'success',
  durationMs = 0,
  module = currentModule(),
) {
  if (
    typeof location !== 'undefined' &&
    /^#\/admin(?:[/?]|$)/.test(location.hash)
  )
    return
  try {
    telemetry.record({
      id: crypto.randomUUID(),
      module,
      operation,
      result,
      durationMs: Math.min(86400000, Math.max(0, Math.round(durationMs))),
      version: releaseVersion,
    })
  } catch {
    /* Optional statistics must never interrupt local work. */
  }
}
export async function measured<T>(
  operation: UsageEvent['operation'],
  work: () => Promise<T>,
  module = currentModule(),
): Promise<T> {
  const start = performance.now(),
    consent = telemetry.capture()
  try {
    const result = await work()
    if (telemetry.unchanged(consent))
      track(operation, 'success', performance.now() - start, module)
    return result
  } catch (e) {
    if (telemetry.unchanged(consent))
      track(
        operation,
        e instanceof Error && e.name === 'AbortError' ? 'cancelled' : 'failure',
        performance.now() - start,
        module,
      )
    throw e
  }
}
