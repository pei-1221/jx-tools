import { limits } from '../domain/resource-limits.ts'

export function runWorker<T>(factory: () => Worker, message: unknown, signal?: AbortSignal, timeout: number = limits.taskMs): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('操作已取消，原项目保持不变。')); return }
    const worker = factory()
    let finished = false
    const finish = (error?: Error, value?: T) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      worker.terminate()
      if (error) reject(error)
      else resolve(value as T)
    }
    const abort = () => finish(new Error('操作已取消，原项目保持不变。'))
    const timer = setTimeout(() => finish(new Error('处理超过 60 秒，已终止。请拆分文件后重试。')), timeout)
    signal?.addEventListener('abort', abort, { once: true })
    worker.onmessage = (event: MessageEvent<{ ok: boolean; value?: T; error?: string }>) => {
      if (event.data.ok) finish(undefined, event.data.value)
      else finish(new Error(event.data.error ?? '文件处理失败。'))
    }
    worker.onerror = () => finish(new Error('后台文件处理失败，原项目保持不变。'))
    worker.onmessageerror = () => finish(new Error('后台处理结果无法读取。'))
    try { worker.postMessage(message) } catch (error) { finish(error instanceof Error ? error : new Error('无法启动文件处理。')) }
  })
}
