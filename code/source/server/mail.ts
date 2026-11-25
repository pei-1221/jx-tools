import { sendMail, type MailConfig } from './ses.ts'
export { mailConfig, sendMail, type MailConfig } from './ses.ts'
import { recordStore, type RecordStore } from './record-store.ts';
import { randomUUID } from 'node:crypto';
import { Store } from './store.ts';
import type { MailJob } from './account-security.ts';
/** Cross-instance lease. Provider timeouts can still cause duplicate delivery; links remain single-use. */
/** 建立使用跨实例租约的后台投递器，并返回手动触发和停止方法。 */
export function mailWorker(source: Store | RecordStore, config: MailConfig | undefined, sender = sendMail) {
    const store = recordStore(source);
    let running = false, stopped = false;
    type ClaimedMail = MailJob & { lease?: string; leaseUntil?: number };
    /** 每轮最多处理十个到期任务，并避免同实例重复启动本轮投递。 */
    const tick = async () => {
        if (!config || running || stopped) return;
        running = true;
        try {
            for (const candidate of (await store.list<ClaimedMail>('mail')).filter(/* 仅选择待处理且已到下一次尝试时间的邮件。 */ j => j.state === 'pending' && j.next <= Date.now()).slice(0, 10)) {
                const lease = randomUUID();
                const job = await store.transaction(/* 事务内重验状态、过期时间和租约，再领取该任务。 */ async () => {
                    const fresh = await store.get<ClaimedMail>('mail', candidate.id);
                    if (!fresh || fresh.state !== 'pending' || fresh.next > Date.now() || (fresh.leaseUntil ?? 0) > Date.now()) return;
                    if (fresh.expires < Date.now()) {
                        await store.put('mail', fresh.id, { ...fresh, state: 'failed', message: '' });
                        return;
                    }
                    await store.put('mail', fresh.id, { ...fresh, lease, leaseUntil: Date.now() + 120000 });
                    return fresh;
                });
                if (!job || stopped) continue;
                let accepted = false;
                try { await sender(config, job); accepted = true; } catch { /* Record only a fixed error code below. */ }
                if (stopped) return;
                await store.transaction(/* 仅由持有当前租约者记录受理、延迟重试或最终失败。 */ async () => {
                    const fresh = await store.get<ClaimedMail>('mail', job.id);
                    if (fresh?.lease !== lease) return;
                    if (accepted) {
                        await store.put('mail', job.id, { ...job, state: 'sent', message: '', sent: Date.now() });
                        await store.put('maintenance', 'mail', { lastAccepted: Date.now() });
                    } else {
                        const attempts = job.attempts + 1;
                        await store.put('mail', job.id, { ...job, attempts, state: attempts >= 5 ? 'failed' : 'pending', message: attempts >= 5 ? '' : job.message, next: Date.now() + Math.min(3600000, 30000 * 2 ** attempts) });
                        await store.audit('service', '邮件投递失败', job.id);
                    }
                });
            }
        } finally { running = false; }
    };
    const timer = setInterval(/* 定时运行一轮队列消费并捕获失败。 */ () => { void tick().catch(/* 仅记录固定投递错误标识，保护邮件内容与收件人。 */ () => console.error('MAIL_WORKER_FAILED')); }, 5000);
    timer.unref();
    return { tick, stop: /* 停止调度新任务并阻止进行中的任务继续提交投递结果。 */ () => { stopped = true; clearInterval(timer); } };
}
