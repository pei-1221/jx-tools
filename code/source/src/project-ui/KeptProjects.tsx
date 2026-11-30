import { useEffect, useState } from 'react'
import { keptProjects, type ProjectSpace } from '../domain/local-project'

/** 只列出当前身份下可恢复的项目，切换身份后丢弃旧结果。 */
export function KeptProjects({ space, pick }: {
  space: ProjectSpace
  pick: (id: string, name: string) => void
}) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof keptProjects>>>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    keptProjects(space).then(
      rows => { if (active) setItems(rows) },
      () => { if (active) setError('无法读取本账号保留的项目。') },
    )
    return () => { active = false }
  }, [space])
  return <>
    {items.map(item => <div key={item.id} className="restore-entry restore-kept">
      <div>
        <span>本账号已保留</span>
        <strong>{item.title}</strong>
        <small>{item.detail}</small>
      </div>
      <button type="button" onClick={() => pick(item.id, item.name)}>恢复此项目</button>
    </div>)}
    {error && <p role="alert">{error}</p>}
  </>
}
