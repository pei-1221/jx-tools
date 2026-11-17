import { Store, type Account } from './store.ts'
import { AccountSecurity, type MailJob } from './account-security.ts'
type Backup = {at:number;size:number;integrity:boolean;offsiteVerified?:boolean}
export function maintenance(store:Store,mailConfigured:boolean) {
  store.db.prepare('SELECT 1').get()
  const backup=store.get<Backup>('maintenance','backup'),restore=store.get<{at:number}>('maintenance','restore'),mail=store.get<{lastAccepted:number}>('maintenance','mail')
  const jobs=store.list<MailJob>('mail')
  return {service:'服务可响应',database:'SQLite 持久化（云环境待验收）',mailConfigured,mailAcceptedAt:mail?.lastAccepted??null,mailDelivery:'投递到收件箱待实测',backup:backup??null,restoreAt:restore?.at??null,
    backupStale:!backup||Date.now()-backup.at>36*3600000,settings:store.get('maintenance','settings')??{alerts:false,email:''},pendingMail:jobs.filter(j=>j.state==='pending').length,failedMail:jobs.filter(j=>j.state==='failed').length,
    events:store.list<{at:string;actor:string;action:string;target:string}>('audit').filter(e=>e.actor==='service'||e.actor==='server').slice(0,50)}
}
export function maintenanceAction(store:Store,security:AccountSecurity,actor:Account,body:Record<string,unknown>) {
  if(actor.role!=='owner')return undefined
  // A test queues mail only to this verified administrator, never an arbitrary address.
  if(body.action==='test-mail') {
    if(!actor.emailVerified||!actor.email)throw new Error('请先在我的账号中验证邮箱')
    security.queue(actor.email,'JX TOOLS 告警渠道测试','这是您在运行维护页面发起的邮件测试。收到后请核对收件地址与时间。')
    store.audit(actor.name,'发起邮件测试','mail');return {ok:true,message:'测试邮件已排队；接口接受不代表收件箱已收到。'}
  }
  if(body.action==='alerts'&&typeof body.enabled==='boolean') {
    if(!actor.emailVerified||!actor.email)throw new Error('请先验证本人邮箱')
    if(!security.options.mailConfigured)throw new Error('邮件服务尚未配置')
    store.put('maintenance','settings',{alerts:body.enabled,email:actor.email,account:actor.id});store.audit(actor.name,'修改告警通知',body.enabled?'开启':'关闭');return {ok:true}
  }
  throw new Error('操作无效')
}
export function checkMaintenanceAlerts(store:Store,security:AccountSecurity) {
  const settings=store.get<{alerts:boolean;account:string}>('maintenance','settings')
  if(!settings?.alerts||!security.options.mailConfigured)return
  const owner=store.get<Account>('account',settings.account)
  if(!owner||owner.role!=='owner'||owner.disabled||!owner.emailVerified||!owner.email)return
  const state=maintenance(store,true),failed=state.backupStale||state.failedMail>0
  const previous=store.get<{failed:boolean;at:number}>('maintenance','alert-state')
  if(previous?.failed===failed&&Date.now()-previous.at<86400000)return
  if(!failed&&!previous?.failed)return
  store.transaction(()=>{
    security.queue(owner.email!,failed?'JX TOOLS 运行告警':'JX TOOLS 运行恢复',failed?'备份超过36小时未成功，或邮件投递存在失败。请进入运行维护检查。':'已检测到新的有效备份且未发现失败邮件。请确认业务状态。')
    store.put('maintenance','alert-state',{failed,at:Date.now()})
    store.audit('service',failed?'触发运行告警':'运行状态恢复','maintenance')
  })
}
