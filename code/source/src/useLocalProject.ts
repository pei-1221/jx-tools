import { useEffect, useRef, useState } from 'react'
import { loadProject, saveProject } from './domain/local-project'
import { upgradeAttendancePolicy } from './domain/attendance-project'
import { dataTask } from './workers/client'
import { upgradeReviewState } from './domain/review-state'
import type { Project, ProjectSnapshot } from './domain/project'

async function validateSnapshot(project: ProjectSnapshot) { await dataTask('validate', { project }) }

export function useLocalProject() {
  const [project, setProject] = useState<Project>()
  const [ready, setReady] = useState(false)
  const [recent, setRecent] = useState<ProjectSnapshot>()
  const [saving, setSaving] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const current = useRef<Project | undefined>(undefined)
  const durable = useRef<ProjectSnapshot | undefined>(undefined)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const epoch = useRef(0)
  const failed = useRef(false)
  const running = useRef(false)

  useEffect(() => {
    let active = true
    loadProject(validateSnapshot).then(
      (snapshot) => {
        if (!active) return
        durable.current = snapshot
        setRecent(snapshot)
        setReady(true)
      },
      (cause) => {
        if (active)
          setError(cause instanceof Error ? cause.message : '无法读取本地项目，请重试恢复。')
      }
    )
    return () => {
      active = false
    }
  }, [])

  function commit(change: (project: Project) => Project): Promise<void> {
    if (!current.current || failed.current)
      return Promise.reject(new Error('请先恢复最近项目后重试。'))
    const previous = current.current
    let next: Project
    try { next = { ...change(previous), revision: previous.revision + 1 } }
    catch (cause) { return Promise.reject(cause) }
    const generation = epoch.current
    current.current = next
    setProject(next)
    setSaving((count) => count + 1)
    setError('')
    const write = queue.current
      .then(async () => {
        if (generation !== epoch.current) throw new Error('本次修改已取消，请恢复最近项目。')
        try {
          await saveProject(next, durable.current, validateSnapshot)
          durable.current = next
          setRecent(next)
          setStatus('项目、配置与结果已保存在本设备。')
        } catch (cause) {
          failed.current = true
          epoch.current++
          const restored =
            durable.current && durable.current.version !== 1 ? durable.current : undefined
          current.current = restored
          setProject(restored)
          const message = cause instanceof Error ? cause.message : '自动保存失败。'
          setStatus('')
          setError(message)
          throw cause
        }
      })
      .finally(() => setSaving((count) => count - 1))
    queue.current = write.catch(() => undefined)
    return write
  }

  function edit(change: (project: Project) => Project) {
    void commit(change).catch((cause) => {
      setError(cause instanceof Error ? cause.message : '自动保存失败。')
    })
  }

  async function open(snapshot: ProjectSnapshot, restoringRecent: boolean) {
    const prepared = await dataTask('prepare', { project: snapshot })
    const base = await upgradeReviewState(prepared, restoringRecent)
    const migrated = upgradeAttendancePolicy(base)
    const policyChanged = migrated !== base
    if (restoringRecent) durable.current = snapshot
    const needsWrite = !restoringRecent || snapshot.version !== migrated.version || policyChanged
    const previousRevision =
      durable.current && durable.current.version !== 1 && durable.current.id === migrated.id
        ? durable.current.revision
        : 0
    const next = {
      ...migrated,
      revision: needsWrite ? Math.max(migrated.revision, previousRevision) + 1 : migrated.revision,
    }
    if (needsWrite) await saveProject(next, durable.current, validateSnapshot)
    durable.current = next
    current.current = next
    failed.current = false
    epoch.current++
    setProject(next)
    setRecent(next)
    setReady(true)
    setStatus(
      policyChanged
        ? '考勤口径已更新，历史结果保留；原外出按因公外出解释，请复核。'
        : snapshot.version === 1
          ? '旧项目已迁移，原始数据和清洗步骤已保留。'
          : '项目、配置与结果已恢复。'
    )
    return next
  }

  async function restore() {
    await queue.current
    const snapshot = await loadProject(validateSnapshot)
    if (!snapshot) {
      durable.current = undefined
      current.current = undefined
      failed.current = false
      setProject(undefined)
      setRecent(undefined)
      setReady(true)
      throw new Error('没有可恢复的本地项目。')
    }
    return open(snapshot, true)
  }

  async function run(operation: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      await queue.current
      await operation()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '本地操作失败。')
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  // Unlike run(), this rejects to the initiating form so drafts clear only after durable success.
  async function transact(change: (project: Project) => Project): Promise<void> {
    if (running.current) throw new Error('正在保存，请稍候。')
    running.current = true
    setBusy(true)
    try {
      await queue.current
      await commit(change)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return {
    project,
    recent,
    ready,
    busy,
    saving: saving > 0,
    error,
    status,
    commit,
    edit,
    open,
    restore,
    run,
    transact,
  }
}
