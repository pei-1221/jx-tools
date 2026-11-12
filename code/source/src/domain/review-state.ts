import type { Project } from './project.ts'
import { readCleaningReviews } from '../cleaning/reviews.ts'

/** Only local migration may read the legacy database. Imported backups never do. */
export async function upgradeReviewState(project: Project, localMigration: boolean): Promise<Project> {
  if (project.version === 4) return project
  const cleaningReviews: NonNullable<Project['cleaningReviews']> = []
  if (localMigration) {
    for (const source of project.versions.filter(data => data.kind === 'source')) {
      const entries = [...await readCleaningReviews('jx:cleaning:reviews:' + JSON.stringify([project.id, source.id]))]
      if (entries.length) cleaningReviews.push({ sourceVersionId: source.id, entries })
    }
  }
  return { ...project, version: 4, cleaningReviews }
}

export function changeReviews(project: Project, sourceVersionId: string,
  change: (entries: Map<string, string | null>) => void): Project {
  if (project.version !== 4 || !project.versions.some(v => v.id === sourceVersionId && v.kind === 'source'))
    throw new Error('核对记录来源已变化，请恢复项目后重试。')
  const entries = new Map(project.cleaningReviews?.find(r => r.sourceVersionId === sourceVersionId)?.entries ?? [])
  change(entries)
  return { ...project, cleaningReviews: [
    ...(project.cleaningReviews ?? []).filter(r => r.sourceVersionId !== sourceVersionId),
    { sourceVersionId, entries: [...entries] },
  ] }
}
