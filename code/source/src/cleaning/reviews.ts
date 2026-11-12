import { versionById } from '../domain/project.ts'
import type { DataVersion, Project } from '../domain/project.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import type { CleaningIssue, CleaningStep } from './types.ts'

// Rule scope is per cell, so selecting additional columns does not change an existing review.
const ruleKeys = new WeakMap<CleaningStep, string>()

export function reviewKey(row: string | number, issue: CleaningIssue, step: CleaningStep, displayed: Cell) {
  let rule = ruleKeys.get(step)
  if (rule === undefined) {
    rule = JSON.stringify(
      Object.entries(step)
        .filter(([name]) => !['id', 'columns', 'checkOnly', 'corrections'].includes(name))
        .sort(([a], [b]) => a.localeCompare(b))
    )
    ruleKeys.set(step, rule)
  }
  return JSON.stringify([row, issue.column, rule, issue.original, displayed, issue.message])
}

export function cleaningReviewSource(project: Project, input: DataVersion) {
  let source = input
  while (source.kind === 'cleaning' && source.parentId)
    source = versionById(project, source.parentId)
  return source
}

function uniqueSourceRows(data: DataVersion) {
  const counts = new Map<number, number>()
  for (const row of data.sourceRows) if (row > 0) counts.set(row, (counts.get(row) ?? 0) + 1)
  return counts
}

export function reviewRowIdentity(input: DataVersion, source: DataVersion) {
  const originalCounts = uniqueSourceRows(source)
  const inputCounts = input === source ? originalCounts : uniqueSourceRows(input)
  return (inputRow: number) => {
    const sourceRow = input.sourceRows[inputRow - 1]
    return inputCounts.get(sourceRow) === 1 && originalCounts.get(sourceRow) === 1
      ? sourceRow
      : input.id + ':' + inputRow
  }
}

// Each key is one reviewed issue. A shared batch ID identifies exactly one confirmation.
export type CleaningReviews = ReadonlyMap<string, string | null>

export const reviewChannel = 'jx-cleaning-reviews'

async function reviewTransaction(
  key: string,
  change?: (reviews: Map<string, string | null>) => void
): Promise<CleaningReviews> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(reviewChannel, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('sheets')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('无法读取此浏览器的本地核对记录。'))
  })
  try {
    return await new Promise<CleaningReviews>((resolve, reject) => {
      const transaction = db.transaction('sheets', change ? 'readwrite' : 'readonly')
      const store = transaction.objectStore('sheets')
      const request = store.get(key)
      let reviews = new Map<string, string | null>()
      let failure: unknown
      request.onsuccess = () => {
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
      transaction.oncomplete = () => resolve(reviews)
      transaction.onabort = () => reject(
        failure ?? new Error('无法保存核对状态，请检查本地存储后重试。')
      )
    })
  } finally {
    db.close()
  }
}

export function readCleaningReviews(key: string) {
  return reviewTransaction(key)
}

export function saveCleaningReviews(key: string, change: (reviews: Map<string, string | null>) => void) {
  return reviewTransaction(key, change)
}
