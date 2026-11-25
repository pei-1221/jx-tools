import { type RecordStore } from './record-store.ts';
import { type Account } from './store.ts';
import { AccountSecurity, type MailJob } from './account-security.ts';
type Backup = {
    at: number;
    size: number;
    integrity: boolean;
    offsiteVerified?: boolean;
};
/** 读取实际存储健康、最近备份、邮件队列和服务审计状态。 */
export async function maintenance(store: RecordStore, mailConfigured: boolean) {
    await store.health();
    const backup = await store.get<Backup>('maintenance', 'backup'), restore = await store.get<{
        at: number;
    }>('maintenance', 'restore'), mail = await store.get<{
        lastAccepted: number;
    }>('maintenance', 'mail');
    const jobs = await store.list<MailJob>('mail');
    return { service: '服务可响应', database: store.backend + ' 持久化（部署与恢复待验收）', mailConfigured, mailAcceptedAt: mail?.lastAccepted ?? null, mailDelivery: '投递到收件箱待实测', backup: backup ?? null, backupPolicy: store.backend === 'SQLite' ? '7份每日、4份每周（需配置任务）' : '云数据库备份策略待配置与实测', restoreAt: restore?.at ?? null,
        backupStale: !backup || Date.now() - backup.at > 36 * 3600000, settings: await store.get('maintenance', 'settings') ?? { alerts: false, email: '' }, pendingMail: jobs.filter(/* 统计尚未处理完毕的邮件。 */ j => j.state === 'pending').length, failedMail: jobs.filter(/* 统计已经达到失败状态的邮件。 */ j => j.state === 'failed').length,
        events: (await store.list<{
            at: string;
            actor: string;
            action: string;
            target: string;
        }>('audit')).filter(/* 仅选取服务或服务器自身留下的维护记录。 */ e => e.actor === 'service' || e.actor === 'server').slice(0, 50) };
}
/** 主管理员可向已验证的本人邮箱测试发信，或修改告警设置。 */
export async function maintenanceAction(store: RecordStore, security: AccountSecurity, actor: Account, body: Record<string, unknown>) {
    if (actor.role !== 'owner')
        return undefined;
    // A test queues mail only to this verified administrator, never an arbitrary address.
    if (body.action === 'test-mail') {
        if (!actor.emailVerified || !actor.email)
            throw new Error('请先在我的账号中验证邮箱');
        await security.queue(actor.email, 'JX TOOLS 告警渠道测试', '这是您在运行维护页面发起的邮件测试。收到后请核对收件地址与时间。');
        await store.audit(actor.name, '发起邮件测试', 'mail');
        return { ok: true, message: '测试邮件已排队；接口接受不代表收件箱已收到。' };
    }
    if (body.action === 'alerts' && typeof body.enabled === 'boolean') {
        if (!actor.emailVerified || !actor.email)
            throw new Error('请先验证本人邮箱');
        if (!security.options.mailConfigured)
            throw new Error('邮件服务尚未配置');
        await store.put('maintenance', 'settings', { alerts: body.enabled, email: actor.email, account: actor.id });
        await store.audit(actor.name, '修改告警通知', body.enabled ? '开启' : '关闭');
        return { ok: true };
    }
    throw new Error('操作无效');
}
/** 按备份超时、发信失败及恢复状态判断是否需要通知主管理员。 */
export async function checkMaintenanceAlerts(store: RecordStore, security: AccountSecurity) {
    const settings = await store.get<{
        alerts: boolean;
        account: string;
    }>('maintenance', 'settings');
    if (!settings?.alerts || !security.options.mailConfigured)
        return;
    const owner = await store.get<Account>('account', settings.account);
    if (!owner || owner.role !== 'owner' || owner.disabled || !owner.emailVerified || !owner.email)
        return;
    const state = await maintenance(store, true), failed = state.backupStale || state.failedMail > 0;
    const previous = await store.get<{
        failed: boolean;
        at: number;
    }>('maintenance', 'alert-state');
    if (previous?.failed === failed && Date.now() - previous.at < 86400000)
        return;
    if (!failed && !previous?.failed)
        return;
    await store.transaction(/* 事务内再次去重，将告警邮件、状态和审计一起写入。 */ async () => {
        const fresh = await store.get<{failed:boolean;at:number}>('maintenance', 'alert-state');
        if (fresh?.failed === failed && Date.now() - fresh.at < 86400000) return;
        await security.queue(owner.email!, failed ? 'JX TOOLS 运行告警' : 'JX TOOLS 运行恢复', failed ? '备份超过36小时未成功，或邮件投递存在失败。请进入运行维护检查。' : '已检测到新的有效备份且未发现失败邮件。请确认业务状态。');
        await store.put('maintenance', 'alert-state', { failed, at: Date.now() });
        await store.audit('service', failed ? '触发运行告警' : '运行状态恢复', 'maintenance');
    });
}
