import { useEffect, useRef, useState } from 'react'
import { loadProject, saveProject, type ProjectSpace } from './domain/local-project'
import { upgradeAttendancePolicy } from './domain/attendance-project'
import { dataTask } from './workers/client'
import { upgradeReviewState } from './domain/review-state'
import type { Project, ProjectSnapshot } from './domain/project'

/** 在恢复前校验快照是否为可接受的项目。 */
async function validateSnapshot(project: ProjectSnapshot) { await dataTask('validate', { project }) }

/** 统一管理本机项目的恢复、编辑与串行保存，向界面暴露任务和错误状态。 */
export function useLocalProject(space: ProjectSpace) {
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

  useEffect(/* 同步组件与外部状态，从浏览器存储恢复项目快照。 */ () => {
    let active = true
    const baseline = durable.current
    loadProject(validateSnapshot, space).then(
      /** 成功返回后，更新recent，更新ready为真。 */
      (snapshot) => {
        if (!active) return
        if (durable.current === baseline) {
          durable.current = snapshot
          setRecent(snapshot)
        }
        setReady(true)
      },
      /** 本地项目读取失败时保留错误原因，供用户重新恢复。 */
      (cause) => {
        if (active)
          setError(cause instanceof Error ? cause.message : '无法读取本地项目，请重试恢复。')
      }
    )
    return /* 卸载后撤销挂载标记，防止异步结果继续更新旧界面。 */ () => {
      active = false
    }
  }, [space])

  /** 分配新修订号并串行落盘。持久化失败时终止该批后续写入并恢复最后一次成功的快照。 */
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
    setSaving(/* 登记待完成的保存请求。 */ (count) => count + 1)
    setError('')
    const write = queue.current
      .then(/* 成功返回后，把项目快照持久化到浏览器，更新recent。 */ async () => {
        if (generation !== epoch.current) throw new Error('本次修改已取消，请恢复最近项目。')
        try {
          await saveProject(next, durable.current, validateSnapshot, space)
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
      .finally(/* 结束时释放占用或重置状态，更新保存状态。 */ () => setSaving(/* 请求成功或失败都扣减待保存的数量。 */ (count) => count - 1))
    queue.current = write.catch(/* 单次写入失败仍释放队列，让后续可用操作继续排队。 */ () => undefined)
    return write
  }

  /** 把调用方的变更应用到当前项目，并经已有的保存队列处理。 */
  function edit(change: (project: Project) => Project) {
    void commit(change).catch(/* 将本次请求失败的原因展示给操作者。 */ (cause) => {
      setError(cause instanceof Error ? cause.message : '自动保存失败。')
    })
  }

  /** 校验并升级待打开的项目；按是否来自当前设备最近快照决定恢复流程。 */
  async function open(snapshot: ProjectSnapshot, restoringRecent: boolean) {
    const {project:prepared,changed:sumsUpdated} = await dataTask('prepare', { project: snapshot })
    const base = await upgradeReviewState(prepared, restoringRecent && space.owner === null)
    const migrated = upgradeAttendancePolicy(base)
    const policyChanged = migrated !== base
    if (restoringRecent) durable.current = snapshot
    const needsWrite = !restoringRecent || snapshot.version !== migrated.version || policyChanged || sumsUpdated
    const previousRevision =
      durable.current && durable.current.version !== 1 && durable.current.id === migrated.id
        ? durable.current.revision
        : 0
    const next = {
      ...migrated,
      revision: needsWrite ? Math.max(migrated.revision, previousRevision) + 1 : migrated.revision,
    }
    if (needsWrite) await saveProject(next, durable.current, validateSnapshot, space)
    durable.current = next
    current.current = next
    failed.current = false
    epoch.current++
    setProject(next)
    setRecent(next)
    setReady(true)
    setStatus(
      policyChanged
        ? '考勤计算口径已更新，历史结果保留，请复核。'
        : snapshot.version === 1
          ? '旧项目已迁移，原始数据和清洗步骤已保留。'
          : '项目、配置与结果已恢复。'
    )
    return next
  }

  /** 恢复已经校验的快照。 */
  async function restore() {
    await queue.current
    const snapshot = await loadProject(validateSnapshot, space)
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

  /** 协调项目异步操作并处理其状态。 */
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
  /** 将相关变更放到同一笔项目更新中。 */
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

  /** 事务已提交，保留下级编辑器，更新后续自动保存的修订基线。 */
  function adopt(next:Project) {
    epoch.current++
    durable.current=next; current.current=next; failed.current=false
    setProject(next);setRecent(next);setReady(true)
  }
  return {
    adopt,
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
