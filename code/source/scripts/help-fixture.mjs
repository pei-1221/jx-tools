import { HelpService } from '../src/help-admin/server/service.ts'
import { statisticsImageIds } from '../src/statistics-guide/content.ts'
import { cleaningImageIds } from '../src/cleaning/guide-document.ts'
import { helpArticles } from '../src/attendance/help-content.ts'
import { imageIds } from '../src/help-admin/model.ts'

/** 每份验收指南独立保存草稿、发布版本和演示图片。 */
function createFixture(imageIdsAllowed) {
  let state = null, revisions = [], queue = Promise.resolve()
  const assets = new Map()
  const store = {
    /** 返回状态副本，避免调用者直接更改测试存储。 */
    state: async () => globalThis.structuredClone(state), /* 按修订号查询帮助版本，缺失时返回空值。 */ revision: async id => revisions.find(/* 匹配指定的帮助版本标识。 */ r => r.id === id) ?? null,
    /** 按较新优先的顺序返回帮助修订历史副本。 */
    revisions: async () => [...revisions].reverse(), /* 按标识读取内存图片，缺失时返回空值。 */ asset: async id => assets.get(id) ?? null,
    /** 串行排队执行帮助写事务，避免测试并发写入互相覆盖。 */
    transaction: work => {
      const next = queue.then(/* 成功后提交草稿和修订快照，失败时保留原状态。 */ async () => {
        let draft = globalThis.structuredClone(state); const versions = [...revisions]
        const result = await work({ /* 读取当前事务的草稿副本。 */ state: async () => draft, /* 在事务中查询目标修订，不存在则返回空值。 */ revision: async id => revisions.find(/* 定位与目标修订号相同的版本。 */ r => r.id === id) ?? null,
          /** 更新事务中的草稿，提交前不影响外部状态。 */
          putState: async value => { draft = value }, /* 向事务内的历史副本追加修订。 */ putRevision: async value => { versions.push(value) } })
        state = draft; revisions = versions; return result
      })
      queue = next.catch(/* 保持事务队列可继续处理后续工作，同时让本次调用方接收失败。 */ () => {}); return next
    },
  }
  const service = new HelpService(store, imageIdsAllowed, new Set(['test-editor']))
  /** 生成帮助正文所引用图片的访问地址映射。 */
  function images(document) { return Object.fromEntries(imageIds(document).map(/* 把图片标识与内存资源地址配对。 */ id => [id, assets.get(id)?.url])) }
  return { service, images, assets,
    /** 仅在打开验收包时将随包发布快照装入本地版本库，保留原版本号。 */
    seed(snapshot) {
      if (!snapshot || state) return
      const { version, document, images: uploads } = snapshot
      for (const [id, url] of Object.entries(uploads)) assets.set(id, { id, fileId: id, url })
      revisions = [{ id: version, document, createdAt: '', note: '随包发布快照' }]
      state = { revision: 1, draft: globalThis.structuredClone(document), publishedId: version }
    },
    /** 清空测试草稿、修订与图片。 */
    reset() { state = null; revisions = []; assets.clear() } }
}
export const fixtures = { attendance: createFixture(new Set(helpArticles.flatMap(/* 汇总各篇内置帮助使用的截图。 */ a => a.steps.map(/* 提取操作步骤关联的截图标识。 */ s => s.shot)))), cleaning: createFixture(cleaningImageIds), statistics: createFixture(statisticsImageIds), statisticsTour: createFixture(statisticsImageIds) }
