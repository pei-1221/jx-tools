import { createContext, useContext } from 'react'
import type { ProjectSpace } from '../domain/local-project'
import type { AccountUser } from './client'
export type ChangeAccount = (operation: () => Promise<AccountUser | null>, clearLocal?: boolean) => Promise<void>
export type AccountContextValue = {
  space: ProjectSpace; user: AccountUser | null; login: () => void; loginToContinue: () => Promise<ProjectSpace | undefined>; logout: () => void; change: ChangeAccount
}
export const AccountContext = createContext<AccountContextValue | null>(null)
/** 获取当前已验证工作区，未建立边界的页面不能访问项目。 */
export function useAccount() {
  const account = useContext(AccountContext)
  if (!account) throw Error('工作区尚未初始化。')
  return account
}
