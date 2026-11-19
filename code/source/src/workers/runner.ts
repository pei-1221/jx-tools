import { limits } from '../domain/resource-limits.ts'

/** 在隔离的 Worker 内执行文件任务，成功、错误、超时或手工取消都将统一回收资源。 */
export function runWorker<T>(factory: () => Worker, message: unknown, signal?: AbortSignal, timeout: number = limits.taskMs): Promise<T> {
  return new Promise(/* 把 Worker 异步返回值包装为一个可取消、可超时的任务。 */ (resolve, reject) => {
    if (signal?.aborted) { reject(new Error('操作已取消，原项目保持不变。')); return }
    const worker = factory()
    let finished = false
    /** 只结束一次并释放计时器、监听和 Worker，避免取消后又写回迟到的结果。 */
    const finish = (error?: Error, value?: T) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      worker.terminate()
      if (error) reject(error)
      else resolve(value as T)
    }
    /** 用户取消时中止任务并保留旧项目。 */
    const abort = () => finish(new Error('操作已取消，原项目保持不变。'))
    const timer = setTimeout(/* 到达处理时限后终止后台任务，以免大文件长时间占用页面。 */ () => finish(new Error('处理超过 60 秒，已终止。请拆分文件后重试。')), timeout)
    signal?.addEventListener('abort', abort, { once: true })
    worker.onmessage = /* 根据后台返回的成功状态交付结果或报告处理错误。 */ (event: MessageEvent<{ ok: boolean; value?: T; error?: string }>) => {
      if (event.data.ok) finish(undefined, event.data.value)
      else finish(new Error(event.data.error ?? '文件处理失败。'))
    }
    worker.onerror = /* 后台线程异常时终止任务并保留原项目。 */ () => finish(new Error('后台文件处理失败，原项目保持不变。'))
    worker.onmessageerror = /* 消息无法反序列化时拒绝此次结果，避免把损坏数据写入项目。 */ () => finish(new Error('后台处理结果无法读取。'))
    try { worker.postMessage(message) } catch (error) { finish(error instanceof Error ? error : new Error('无法启动文件处理。')) }
  })
}
