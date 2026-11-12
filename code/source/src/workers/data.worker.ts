import { executeTask } from './tasks.ts'
import type { Request } from './tasks.ts'

self.onmessage = (event: MessageEvent<Request>) => {
  void executeTask(event.data).then(
    value => self.postMessage({ ok: true, value }),
    (error: unknown) => self.postMessage({ ok: false, error: error instanceof Error ? error.message : '文件处理失败。' }),
  )
}
