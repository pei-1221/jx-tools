import type { Project } from './project.ts'
import { readCleaningReviews } from '../cleaning/reviews.ts'

/** Only local migration may read the legacy database. Imported backups never do. */
/** 兼容旧项目中已保存的核对状态。 */
export async function upgradeReviewState(project: Project, localMigration: boolean): Promise<Project> {
  if (project.version === 4) return project
  const cleaningReviews: NonNullable<Project['cleaningReviews']> = []
  if (localMigration) {
    for (const source of project.versions.filter(/* 保留满足“kind等于“来源””的记录。 */ data => data.kind === 'source')) {
      const entries = [...await readCleaningReviews('jx:cleaning:reviews:' + JSON.stringify([project.id, source.id]))]
      if (entries.length) cleaningReviews.push({ sourceVersionId: source.id, entries })
    }
  }
  return { ...project, version: 4, cleaningReviews }
}

/** 将人工核对变更合入当前状态。 */
export function changeReviews(project: Project, sourceVersionId: string,
  change: (entries: Map<string, string | null>) => void): Project {
  if (project.version !== 4 || !project.versions.some(/* 检查是否存在满足“标识等于sourceVersionId且kind等于“来源””的记录。 */ v => v.id === sourceVersionId && v.kind === 'source'))
    throw new Error('核对记录来源已变化，请恢复项目后重试。')
  const entries = new Map(project.cleaningReviews?.find(/* 查找首个满足“sourceVersionId等于sourceVersionId”的记录。 */ r => r.sourceVersionId === sourceVersionId)?.entries ?? [])
  change(entries)
  return { ...project, cleaningReviews: [
    ...(project.cleaningReviews ?? []).filter(/* 保留满足“sourceVersionId不等于sourceVersionId”的记录。 */ r => r.sourceVersionId !== sourceVersionId),
    { sourceVersionId, entries: [...entries] },
  ] }
}
