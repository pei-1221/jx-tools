import { AccountSecurity, SecurityError, type Session } from './account-security.ts'
import type { Account } from './store.ts'
/** 将四个公开账号验证入口分派至对应的令牌或邮件验证方法。 */
export function publicSecurityRoute(service:AccountSecurity,route:string,body:Record<string,unknown>) {
  if(route==='/api/auth/reset-request')return service.requestReset(body.identifier)
  if(route==='/api/auth/link-info')return service.inspect(body.token)
  if(route==='/api/auth/link-complete')return service.complete(body.token,body)
  if(route==='/api/auth/invite-enrollment')return service.invitationEnrollment(body.token)
  throw new SecurityError('不存在',404)
}
/** 将已认证邀请分派到管理员流程，其余账号路径交给本人安全设置。 */
export function privateSecurityRoute(service:AccountSecurity,route:string,body:Record<string,unknown>,actor:Account,session:Session) {
  if(route==='/api/admin/invite')return service.invite(actor,body,session)
  return service.action(actor,session,route.slice('/api/account/'.length),body)
}
