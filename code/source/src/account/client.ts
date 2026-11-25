export type AccountUser = { id: string; label: string; expires: number }
export type AccountSession = { user: AccountUser | null; version: string }
export const accountsEnabled = import.meta.env.VITE_ACCOUNT_ENABLED === '1' && location.protocol !== 'file:'

export class AccountRequestError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
/** 登录仅向同源账号接口发送必要字段；业务项目从不作为参数传入。 */
async function request<T>(action: string, body?: Record<string, string>): Promise<T> {
  const response = await fetch('/api/account/' + action, {
    method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
  })
  if (!response.headers.get('Content-Type')?.includes('application/json')) throw Error('账号服务暂未开放，可继续以游客使用。')
  const result = await response.json()
  if (!response.ok) throw new AccountRequestError(response.status,typeof result.error === 'string' ? result.error : '账号操作失败，请重试。')
  return result as T
}
export const accountApi = {
  session: () => request<AccountSession>('session'),
  send: (email: string, version: string) => request<{ challenge: string }>('send',{ email, version }),
  verify: (email: string, code: string, challenge: string, version: string) => request<{ user: AccountUser }>('verify',{ email, code, challenge, version }),
  logout: () => request('logout',{}),
}
