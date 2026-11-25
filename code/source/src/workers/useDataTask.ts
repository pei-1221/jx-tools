import { useEffect, useRef, useState } from 'react'
import { dataTask } from './client'
import type { Inputs } from './tasks'

/** 将 Worker 任务的状态和取消机制连接到界面。 */
export function useDataTask() {
  const controller = useRef<AbortController | undefined>(undefined)
  const [processing, setProcessing] = useState(false)
  useEffect(/* 在组件卸载时终止该组件发起的文件处理。 */ () => /* 取消仍在进行的后台处理，避免旧结果写回已离开的页面。 */ () => controller.current?.abort(), [])
  /** 开始一次受控的数据操作。 */
  async function task<K extends keyof Inputs>(kind: K, input: Inputs[K]) {
    if (controller.current) throw new Error('已有文件任务正在处理。')
    const next = new AbortController()
    controller.current = next
    setProcessing(true)
    try { return await dataTask(kind, input, next.signal) }
    finally { controller.current = undefined; setProcessing(false) }
  }
  return { task, processing, /* 用户主动取消时向当前任务发送终止信号。 */ cancel: () => controller.current?.abort() }
}
