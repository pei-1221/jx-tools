import DataWorker from './data.worker?worker&inline'
import { runWorker } from './runner.ts'
import type { Inputs, Outputs } from './tasks.ts'

export function dataTask<K extends keyof Inputs>(kind: K, input: Inputs[K], signal?: AbortSignal): Promise<Outputs[K]> {
  return runWorker<Outputs[K]>(() => new DataWorker(), { kind, input }, signal)
}
