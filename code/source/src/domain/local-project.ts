import type { ProjectSnapshot } from './project.ts'
import { validateProject } from './project-validation.ts'
export type { ProjectSnapshot } from './project.ts'

async function withProjectStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('jianxu-d1-project', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('projects')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('projects', mode)
      const request = run(transaction.objectStore('projects'))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? new Error('本地存储事务已取消。'))
    })
  } finally {
    db.close()
  }
}

function sameSnapshot(left: ProjectSnapshot | undefined, right: ProjectSnapshot | undefined) {
  if (!left || !right) return left === right
  if (left.version !== 1 && right.version !== 1)
    return left.id === right.id && left.revision === right.revision
  return JSON.stringify(left) === JSON.stringify(right)
}

export async function saveProject(
  snapshot: ProjectSnapshot,
  expected: ProjectSnapshot | undefined,
  validate: (value: ProjectSnapshot) => void | Promise<void> = validateProject,
): Promise<void> {
  await validate(snapshot)
  await withProjectStore('readwrite', (store) => {
    const request = store.get('latest')
    request.onsuccess = () => {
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
  }).catch(() => {
    throw new Error('项目保存失败或已被其他页面更新，请恢复最近项目后重试。')
  })
}

export async function loadProject(validate: (value: ProjectSnapshot) => void | Promise<void> = validateProject): Promise<ProjectSnapshot | undefined> {
  const snapshot = await withProjectStore<ProjectSnapshot | undefined>('readonly', (store) =>
    store.get('latest')
  )
  if (snapshot) await validate(snapshot)
  return snapshot
}
