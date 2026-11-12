import { useEffect, useRef, useState } from 'react'
import { dataTask } from './client'
import type { Inputs } from './tasks'

export function useDataTask() {
  const controller = useRef<AbortController | undefined>(undefined)
  const [processing, setProcessing] = useState(false)
  useEffect(() => () => controller.current?.abort(), [])
  async function task<K extends keyof Inputs>(kind: K, input: Inputs[K]) {
    if (controller.current) throw new Error('已有文件任务正在处理。')
    const next = new AbortController()
    controller.current = next
    setProcessing(true)
    try { return await dataTask(kind, input, next.signal) }
    finally { controller.current = undefined; setProcessing(false) }
  }
  return { task, processing, cancel: () => controller.current?.abort() }
}
