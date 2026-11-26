export type AccountUser = { id: string; label: string; expires: number; hasPassword: boolean; devices: number }
export type AccountSession = { user: AccountUser | null; version: string }
export const accountsEnabled = import.meta.env.VITE_ACCOUNT_ENABLED === '1' && location.protocol !== 'file:'

export class AccountRequestError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
/** 登录仅向同源账号接口发送必要字段；业务项目从不作为参数传入。 */
export async function request<T>(action: string, body?: Record<string, string | boolean>): Promise<T> {
  const response = await fetch('/api/account/' + action, {
    method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
  })
  if (!response.headers.get('Content-Type')?.includes('application/json')) throw Error('账号服务暂未开放，可继续以游客使用。')
  const result = await response.json()
  if (!response.ok) throw new AccountRequestError(response.status, typeof result.error === 'string' ? result.error : '账号操作失败，请重试。')
  return result as T
}
export type Purpose = 'login' | 'reset' | 'set-password' | 'email-old' | 'email-new' | 'delete'
export type Proof = { code: string; challenge: string }
type SignedIn = { user: AccountUser }
export const accountApi = {
  session: () => request<AccountSession>('session'),
  send: (email: string, version: string, purpose: Purpose = 'login') => request<{ challenge: string }>('send', { email, version, purpose }),
  verify: (email: string, code: string, challenge: string, version: string, releaseOthers = false) => request<{ user: AccountUser }>('verify', { email, code, challenge, version, releaseOthers }),
  passwordLogin: (email: string, password: string, version: string) => request<SignedIn>('password-login', { email, password, version }),
  reset: (email: string, password: string, version: string, proof: Proof) => request('reset', { email, password, version, ...proof }),
  setPassword: (password: string, version: string, proof: Proof) => request<SignedIn>('set-password', { password, version, ...proof }),
  changePassword: (current: string, password: string) => request<SignedIn>('change-password', { current, password }),
  changeEmail: (email: string, old: Proof, fresh: Proof) => request<SignedIn>('change-email', { email, oldChallenge: old.challenge, oldCode: old.code, ...fresh }),
  revokeOthers: () => request<SignedIn>('revoke-others', {}),
  erase: (proof: Proof) => request('delete', { ...proof }),
  logout: () => request('logout', {}),
}
