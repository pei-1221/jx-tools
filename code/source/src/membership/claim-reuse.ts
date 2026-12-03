import { accountApi } from '../account/client'
import { currentSpace, sameSpace, type ProjectSpace } from '../domain/local-project'

/** 账号方案在已验证的本机工作区执行。异步操作结束后再次检查文件和账号归属。 */
export async function runFreeReuse<T>(space: ProjectSpace, active: () => boolean, prepare: () => Promise<T>) {
  async function verify() {
    if (!active() || !sameSpace(space, await currentSpace())) throw Error('当前账号或文件已经变化，请重新打开。')
    if (space.owner && (await accountApi.session()).user?.id !== space.owner) throw Error('账号已切换，请重新打开。')
    if (!active()) throw Error('当前文件已经变化，请重新打开。')
  }
  await verify()
  const result = await prepare()
  await verify()
  return result
}
