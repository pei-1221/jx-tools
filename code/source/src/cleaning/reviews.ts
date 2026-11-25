import { versionById } from '../domain/project.ts'
import type { DataVersion, Project } from '../domain/project.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import type { CleaningIssue, CleaningStep } from './types.ts'

// Rule scope is per cell, so selecting additional columns does not change an existing review.
const ruleKeys = new WeakMap<CleaningStep, string>()

/** 为同一源数据问题生成稳定的核对键。 */
export function reviewKey(row: string | number, issue: CleaningIssue, step: CleaningStep, displayed: Cell) {
  let rule = ruleKeys.get(step)
  if (rule === undefined) {
    rule = JSON.stringify(
      Object.entries(step)
        .filter(/* 保留满足“不满足“['id', 'columns', 'checkOnly', 'corrections']包含名称””的记录。 */ ([name]) => !['id', 'columns', 'checkOnly', 'corrections'].includes(name))
        .sort(/* 对规则设置的键排序，使等价设置产生一致的核对标识。 */ ([a], [b]) => a.localeCompare(b))
    )
    ruleKeys.set(step, rule)
  }
  return JSON.stringify([row, issue.column, rule, issue.original, displayed, issue.message])
}

/** 定位核对记录所属的清洗来源。 */
export function cleaningReviewSource(project: Project, input: DataVersion) {
  let source = input
  while (source.kind === 'cleaning' && source.parentId)
    source = versionById(project, source.parentId)
  return source
}

/** 对问题涉及的源行去重。 */
function uniqueSourceRows(data: DataVersion) {
  const counts = new Map<number, number>()
  for (const row of data.sourceRows) if (row > 0) counts.set(row, (counts.get(row) ?? 0) + 1)
  return counts
}

/** 标识一个可跨预览匹配的原始行。 */
export function reviewRowIdentity(input: DataVersion, source: DataVersion) {
  const originalCounts = uniqueSourceRows(source)
  const inputCounts = input === source ? originalCounts : uniqueSourceRows(input)
  return /* 为输入行选择可跨预览稳定匹配的身份，以区别同值的不同行。 */ (inputRow: number) => {
    const sourceRow = input.sourceRows[inputRow - 1]
    return inputCounts.get(sourceRow) === 1 && originalCounts.get(sourceRow) === 1
      ? sourceRow
      : input.id + ':' + inputRow
  }
}

// Each key is one reviewed issue. A shared batch ID identifies exactly one confirmation.
export type CleaningReviews = ReadonlyMap<string, string | null>

export const reviewChannel = 'jx-cleaning-reviews'

/** 将一组核对变更作为同一笔操作处理。 */
async function reviewTransaction(
  key: string,
  change?: (reviews: Map<string, string | null>) => void
): Promise<CleaningReviews> {
  const db = await new Promise<IDBDatabase>(/* 打开浏览器本地核对数据库，等待连接可用于事务。 */ (resolve, reject) => {
    const request = indexedDB.open(reviewChannel, 1)
    request.onupgradeneeded = /* 首次升级时建立按工作表存放核对记录的存储区。 */ () => request.result.createObjectStore('sheets')
    request.onsuccess = /* 读取成功后，结束等待并返回结果。 */ () => resolve(request.result)
    request.onerror = /* 发生错误时，以错误结束等待。 */ () => reject(new Error('无法读取此浏览器的本地核对记录。'))
  })
  try {
    return await new Promise<CleaningReviews>(/* 把本地存储事务转换成可等待的核对结果。 */ (resolve, reject) => {
      const transaction = db.transaction('sheets', change ? 'readwrite' : 'readonly')
      const store = transaction.objectStore('sheets')
      const request = store.get(key)
      let reviews = new Map<string, string | null>()
      let failure: unknown
      request.onsuccess = /* 读取成功后，应用工作台变更并通知上层更新当前状态，保存记录。 */ () => {
        reviews = request.result instanceof Map ? request.result : reviews
        if (!change) return
        try {
          change(reviews)
          if (reviews.size) store.put(reviews, key)
          else store.delete(key)
        } catch (cause) {
          failure = cause
          transaction.abort()
        }
      }
      transaction.oncomplete = /* 提交完成后，结束等待并返回结果。 */ () => resolve(reviews)
      transaction.onabort = /* 事务中止时，以错误结束等待。 */ () => reject(
        failure ?? new Error('无法保存核对状态，请检查本地存储后重试。')
      )
    })
  } finally {
    db.close()
  }
}

/** 读取当前来源已有的核对信息。 */
export function readCleaningReviews(key: string) {
  return reviewTransaction(key)
}

/** 将核对记录保存到匹配的数据来源。 */
export function saveCleaningReviews(key: string, change: (reviews: Map<string, string | null>) => void) {
  return reviewTransaction(key, change)
}
