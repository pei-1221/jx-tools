import type { Project, ProjectSnapshot } from './project.ts'
import { sourceForVersion, toolNames } from './project.ts'
import { validateProject } from './project-validation.ts'
export type { ProjectSnapshot } from './project.ts'

export type ProjectSpace = Readonly<{ owner: string | null; generation: string; validUntil?: number }>
export const initialGuest: ProjectSpace = { owner: null, generation: 'initial' }
const identityKey = 'active-workspace'

/** 每次身份切换都产生新的代号，即使切回同一账号，旧标签页也不能续写。 */
export function sameSpace(left: ProjectSpace, right: ProjectSpace) {
  return left.owner === right.owner && left.generation === right.generation
}

/** 标签页在后台时定时器可能延迟；实际读写也检查本次服务器会话的截止时间。 */
function checkExpiry(space: ProjectSpace) {
  if (space.validUntil !== undefined && space.validUntil <= Date.now()) throw new Error('登录已到期，请重新打开工作台。')
}

/** 游客沿用已有键；账号使用服务端确认的编号，与用户填写的邮箱无关。 */
function projectKey(space: ProjectSpace): IDBValidKey {
  return space.owner === null ? 'latest' : ['account', space.owner, 'latest']
}

/** 在一个事务中检查当前身份并执行读写；只在事务提交后交付结果。 */
async function inStore<T>(mode: IDBTransactionMode, expected: ProjectSpace | null,
  operation: (store: IDBObjectStore, current: ProjectSpace, done: (result: T) => void, fail: (error: Error) => void) => void): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('jianxu-d1-project', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('projects')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('projects', mode)
      const store = tx.objectStore('projects')
      let result: T
      let error: Error | undefined
      const fail = (cause: Error) => { error = cause; tx.abort() }
      const identity = store.get(identityKey)
      identity.onsuccess = () => {
        const current: ProjectSpace = identity.result ?? initialGuest
        if (expected && !sameSpace(expected, current)) return fail(new Error('身份已切换，请重新打开工作台。'))
        try { operation(store, current, value => { result = value }, fail) }
        catch (cause) { fail(cause instanceof Error ? cause : new Error('本地存储操作失败。')) }
      }
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(error ?? tx.error ?? new Error('本地存储事务已取消。'))
    })
  } finally { db.close() }
}

/** 读取本机当前工作区标记；标记只用于防止串写，不能代替登录验证。 */
export function currentSpace() {
  return inStore<ProjectSpace>('readonly', null, (_store, current, done) => done(current))
}

/** 切换身份和废止旧页面写入资格在同一事务内完成。 */
export function switchSpace(expected: ProjectSpace, owner: string | null, clearPrevious = false) {
  const next: ProjectSpace = { owner, generation: crypto.randomUUID() }
  return inStore<ProjectSpace>('readwrite', expected, (store, _current, done) => {
    if (clearPrevious && expected.owner !== null && owner === null) { store.delete(archiveRange(expected.owner)); store.delete(projectKey(expected)); store.delete(['reuse',expected.owner]) }
    store.put(next, identityKey)
    done(next)
  })
}

/** 服务端确认注销后重试指定旧账号的清理。游客键和其他账号不会被访问。 */
export function clearClosedProject(owner: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(owner)) throw Error('本机清理标识无效。')
  return inStore<void>('readwrite',null,(store,_current,done)=>{
    store.delete(archiveRange(owner))
    store.delete(projectKey({owner,generation:''}))
    store.delete(['reuse',owner])
    done()
  })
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
  space: ProjectSpace = initialGuest,
): Promise<void> {
  await validate(snapshot)
  await inStore<void>('readwrite', space, (store, _current, done, fail) => {
    checkExpiry(space)
    const key = projectKey(space)
    const request = store.get(key)
    request.onsuccess = () => {
      if (space.validUntil !== undefined && space.validUntil <= Date.now()) return fail(new Error('登录已到期，请重新打开工作台。'))
      if (!sameSnapshot(request.result, expected)) return fail(new Error('项目已被其他页面更新，请恢复最近项目后重试。'))
      try { store.put(snapshot, key); done() }
      catch { fail(new Error('项目保存失败，请检查本地存储空间。')) }
    }
  })
}

/** 在已验证的工作区读取项目并校验快照。 */
export async function loadProject(validate: (value: ProjectSnapshot) => void | Promise<void> = validateProject,
  space: ProjectSpace = initialGuest): Promise<ProjectSnapshot | undefined> {
  const snapshot = await inStore<ProjectSnapshot | undefined>('readonly', space, (store, _current, done) => {
    checkExpiry(space)
    const request = store.get(projectKey(space))
    request.onsuccess = () => done(request.result)
  })
  if (snapshot) await validate(snapshot)
  checkExpiry(space)
  return snapshot
}

/** 在已验证的账号空间读写本机复用配置，读取和合并写入使用同一 IndexedDB 事务。 */
export function reuseTemplates<T>(space: ProjectSpace, module: 'attendance'|'cleaning', edit?: {name: string; value?: T; expected?: T}) {
  return inStore<Record<string,T>>(edit ? 'readwrite' : 'readonly', space, (store, _current, done, fail) => {
    checkExpiry(space)
    if (!space.owner) throw Error('请先登录。')
    const key = ['reuse',space.owner], read = store.get(key)
    read.onsuccess = () => {
      const saved = read.result ?? {}, values: Record<string,T> = Object.assign(Object.create(null), saved[module])
      if (edit) {
        if(edit.expected!==undefined && JSON.stringify(values[edit.name])!==JSON.stringify(edit.expected))return fail(new Error('规则已在其他页面修改，请重新打开后核对。'))
        if (edit.value === undefined) delete values[edit.name]
        else if (edit.expected===undefined && Object.hasOwn(values,edit.name)) return fail(new Error('模板名称已存在，请使用其他名称。'))
        else values[edit.name] = edit.value
        store.put({...saved,[module]:values},key)
      }
      done(values)
    }
  })
}

/** 仅枚举当前账号的保留项目，文件内容不会随列表读取。 */
function archiveRange(owner:string) {
  return IDBKeyRange.bound(['continued',owner],['continued',owner,[]])
}
function archivePrevious(store:IDBObjectStore,owner:string,project?:ProjectSnapshot) {
  if(project)store.add(project,['continued',owner,crypto.randomUUID(),project.fileName])
}
/** 按实际工作簿及所选月份生成恢复摘要，旧版沿用工作表名称。 */
export function projectSummary(project: ProjectSnapshot) {
  if (project.version === 1) return { title: project.fileName, detail: project.sheetName }
  const tool = project.lastTool
  const inputId = project.modules[tool].inputId
  const title = inputId ? sourceForVersion(project, inputId).fileName : project.fileName
  const month = project.modules.attendance.config.month
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)
  const detail = tool === 'attendance'
    ? match ? `${match[1]} 年 ${Number(match[2])} 月考勤` : '考勤月份未选择'
    : [toolNames[tool], project.sheetName].filter(Boolean).join(' · ')
  return { title, detail }
}

/** 单次只读取一份历史快照，向界面交付摘要和原有存储键。 */
export function keptProjects(space: ProjectSpace) {
  type Entry = { id: string; name: string; title: string; detail: string }
  return inStore<Entry[]>('readonly', space, (store, _, done, fail) => {
    checkExpiry(space)
    if (!space.owner) return done([])
    const items: Entry[] = []
    const request = store.openCursor(archiveRange(space.owner))
    request.onsuccess = () => {
      try {
        checkExpiry(space)
        const cursor = request.result
        if (!cursor) return done(items)
        const [, , id, name] = cursor.key as string[]
        items.push({ id, name, ...projectSummary(cursor.value) })
        cursor.continue()
      } catch { fail(new Error('无法读取本账号保留的项目。')) }
    }
  })
}

/** 登录成功后，在同一事务内转移指定修订、保留原账号项目并撤销旧标签页写权限。 */
export function continueGuest(expected:ProjectSpace,owner:string,expires:number,source:Project,current:Project,remaining?:Project) {
  if(expected.owner!==null||!owner)throw Error('仅支持继续本页游客项目。')
  const next={owner,generation:crypto.randomUUID(),validUntil:expires}
  return inStore<ProjectSpace>('readwrite',expected,(store,_,done,fail)=>{
    const guest=store.get(projectKey(expected)),previous=store.get(projectKey(next))
    previous.onsuccess=()=>{
      if(expires<=Date.now()||!sameSnapshot(guest.result,source))return fail(Error('游客项目或登录状态已变化，请重新核对。'))
      archivePrevious(store,owner,previous.result)
      store.put(current,projectKey(next))
      if(remaining)store.put(remaining,projectKey(expected))
      else store.delete(projectKey(expected))
      store.put({owner,generation:next.generation},identityKey)
      done(next)
    }
  })
}

/** 取回保留项目时同步保留当前项目，其他页面更新过的版本不能覆盖。 */
export function swapKeptProject(space:ProjectSpace,id:string,name:string,expected?:ProjectSnapshot) {
  return inStore<void>('readwrite',space,(store,_,done,fail)=>{
    checkExpiry(space)
    if(!space.owner)throw Error('请先登录。')
    const owner=space.owner,key=['continued',owner,id,name]
    const current=store.get(projectKey(space)),saved=store.get(key)
    saved.onsuccess=()=>{
      if(!saved.result||!sameSnapshot(current.result,expected))return fail(Error('项目已变化，请重新打开。'))
      archivePrevious(store,owner,current.result)
      store.put(saved.result,projectKey(space));store.delete(key);done()
    }
  })
}
