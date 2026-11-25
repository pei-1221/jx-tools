import { executeTask } from './tasks.ts'
import type { Request } from './tasks.ts'

self.onmessage = /* 收到任务消息时，按任务类型执行数据读取、处理或文件导出。 */ (event: MessageEvent<Request>) => {
  void executeTask(event.data).then(
    /** 成功返回后，模拟 Worker 接收任务消息。 */
    value => self.postMessage({ ok: true, value }),
    /** 成功返回后，模拟 Worker 接收任务消息。 */
    (error: unknown) => self.postMessage({ ok: false, error: error instanceof Error ? error.message : '文件处理失败。' }),
  )
}
