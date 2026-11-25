import DataWorker from './data.worker?worker&inline'
import { runWorker } from './runner.ts'
import type { Inputs, Outputs } from './tasks.ts'

/** 创建数据处理 Worker 并提交指定任务。 */
export function dataTask<K extends keyof Inputs>(kind: K, input: Inputs[K], signal?: AbortSignal): Promise<Outputs[K]> {
  return runWorker<Outputs[K]>(/* 计算 new DataWorker()。 */ () => new DataWorker(), { kind, input }, signal)
}
