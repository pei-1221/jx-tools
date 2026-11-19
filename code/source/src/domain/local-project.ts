import type { ProjectSnapshot } from './project.ts'
import { validateProject } from './project-validation.ts'
export type { ProjectSnapshot } from './project.ts'

/** 在浏览器项目库执行一次事务。事务提交后返回结果，失败向上传递，并在退出时关闭连接。 */
async function withProjectStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await new Promise<IDBDatabase>(/* 异步打开本地项目数据库，等待首次建表或连接完成。 */ (resolve, reject) => {
    const request = indexedDB.open('jianxu-d1-project', 1)
    request.onupgradeneeded = /* 首次建立项目存储区，后续打开沿用已有数据。 */ () => request.result.createObjectStore('projects')
    request.onsuccess = /* 数据库打开成功，向事务处理逻辑交付当前连接。 */ () => resolve(request.result)
    request.onerror = /* 数据库打开失败，将原始错误交给调用方。 */ () => reject(request.error)
  })
  try {
    return await new Promise<T>(/* 将 IndexedDB 的事务级完成与中止事件转换为调用方可等待的结果。 */ (resolve, reject) => {
      const transaction = db.transaction('projects', mode)
      const request = run(transaction.objectStore('projects'))
      transaction.oncomplete = /* 以事务最终提交为成功条件，避免只凭单条写入请求的成功提示保存完成。 */ () => resolve(request.result)
      transaction.onabort = /* 事务被回滚时拒绝保存，即使单项请求此前已成功。 */ () => reject(transaction.error ?? new Error('本地存储事务已取消。'))
    })
  } finally {
    db.close()
  }
}

/** 校验并发写入的基线；有修订号的版本按项目与修订比较，旧格式逐值核对。 */
function sameSnapshot(left: ProjectSnapshot | undefined, right: ProjectSnapshot | undefined) {
  if (!left || !right) return left === right
  if (left.version !== 1 && right.version !== 1)
    return left.id === right.id && left.revision === right.revision
  return JSON.stringify(left) === JSON.stringify(right)
}

/** 校验项目并在同一个读写事务中核对旧版本和写入新快照，防止另一页面的更新被覆盖。 */
export async function saveProject(
  snapshot: ProjectSnapshot,
  expected: ProjectSnapshot | undefined,
  validate: (value: ProjectSnapshot) => void | Promise<void> = validateProject,
): Promise<void> {
  await validate(snapshot)
  await withProjectStore('readwrite', /* 在同一事务中先读取最近版本，避免基线核对与写入之间出现并发覆盖。 */ (store) => {
    const request = store.get('latest')
    request.onsuccess = /* 基线匹配才写入新快照；冲突或异常时回滚事务。 */ () => {
      try {
        if (!sameSnapshot(request.result, expected)) {
          store.transaction.abort()
          return
        }
        store.put(snapshot, 'latest')
      } catch {
        store.transaction.abort()
      }
    }
    return request
  }).catch(/* 向调用方报告保存失败，并提示恢复最新项目后重试。 */ () => {
    throw new Error('项目保存失败或已被其他页面更新，请恢复最近项目后重试。')
  })
}

/** 读取浏览器最新项目，完成结构校验才返回给恢复流程。 */
export async function loadProject(validate: (value: ProjectSnapshot) => void | Promise<void> = validateProject): Promise<ProjectSnapshot | undefined> {
  const snapshot = await withProjectStore<ProjectSnapshot | undefined>('readonly', /* 用只读事务取得本机最近保存的快照。 */ (store) =>
    store.get('latest')
  )
  if (snapshot) await validate(snapshot)
  return snapshot
}
