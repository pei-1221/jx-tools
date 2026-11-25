import { useEffect, useId, useState } from 'react'

export type GuideStep = readonly [title: string, description: string]

export const homeGuide: readonly GuideStep[] = [
  ['选一个工具', '按你的任务打开下方工具'],
  ['导入文件', '选择 XLSX、XLS 或 CSV'],
  ['处理并导出', '核对结果后下载文件'],
]

const seenInSession = new Set<string>()

/** 读取和保存当前工具的首次引导状态。 */
export function useFirstVisitGuide(scope: string, automatic = true) {
  const key = 'jx:guide:v1:' + scope
  const [firstVisit] = useState(/* 首次挂载时读取本机是否已看过指引。 */ () => {
    if (seenInSession.has(key)) return false
    try {
      return localStorage.getItem(key) !== 'seen'
    } catch {
      return true
    }
  })
  const [override, setVisible] = useState<boolean>()
  const visible = override ?? (firstVisit && automatic)

  useEffect(/* 在指引显示状态变化时同步相关页面交互。 */ () => {
    if (!visible) return
    seenInSession.add(key)
    try {
      localStorage.setItem(key, 'seen')
    } catch {
      // The in-memory preference covers browsers with storage disabled.
    }
  }, [key, visible])

  return { visible, setVisible }
}

/** 按操作顺序显示指引步骤。 */
export function GuideSteps({ steps }: { steps: readonly GuideStep[] }) {
  return (
    <ol className="guide-steps">
      {steps.map(/* 按顺序列出首次使用的步骤和操作说明。 */ ([title, description], index) => (
        <li key={title}>
          <span aria-hidden="true">{index + 1}</span>
          <div>
            <strong>{title}</strong>
            <small>{description}</small>
          </div>
        </li>
      ))}
    </ol>
  )
}

/** 在首次访问时提供工具使用引导。 */
export function FirstVisitGuide({
  id,
  title,
  steps,
  className,
  onClose,
}: {
  id?: string
  title: string
  steps: readonly GuideStep[]
  className: string
  onClose: () => void
}) {
  const heading = useId()
  return (
    <section id={id} className={'first-visit-guide ' + className} aria-labelledby={heading}>
      <div className="guide-heading">
        <h2 id={heading}>{title}</h2>
        <button type="button" className="guide-close" aria-label="关闭引导" onClick={onClose}>
          ×
        </button>
      </div>
      <GuideSteps steps={steps} />
    </section>
  )
}
