import { createHash, createHmac } from 'node:crypto'
import type { MailJob } from './account-security.ts'
export type MailConfig = {
    secretId: string;
    secretKey: string;
    token?: string;
    region: string;
    from: string;
    templateId: number;
};
/** 读取发信配置，缺少必要参数时返回未配置状态。 */
export function mailConfig(env = process.env): MailConfig | undefined {
    if (!env.JX_SES_SECRET_ID || !env.JX_SES_SECRET_KEY || !env.JX_SES_FROM || !env.JX_SES_TEMPLATE_ID)
        return undefined;
    const templateId = Number(env.JX_SES_TEMPLATE_ID), region = env.JX_SES_REGION ?? 'ap-guangzhou';
    if (!Number.isSafeInteger(templateId) || templateId < 1 || !['ap-guangzhou', 'ap-hongkong'].includes(region))
        throw new Error('邮件模板或地域配置无效');
    return { secretId: env.JX_SES_SECRET_ID, secretKey: env.JX_SES_SECRET_KEY, token: env.JX_SES_TOKEN, from: env.JX_SES_FROM, templateId, region };
}
/** 计算签名协议所需的 SHA-256 十六进制摘要。 */
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
/** 生成下一步签名所需的 HMAC 二进制值。 */
const hmac = (key: Buffer | string, s: string) => createHmac('sha256', key).update(s).digest();
/** Tencent SES approved template variables: message (plain text). No attachments. */
/** 按腾讯云签名协议提交邮件，只有返回消息编号才视为受理。 */
export async function sendMail<T extends Pick<MailJob, 'to' | 'subject' | 'message'>>(config: MailConfig, job: T, transport: typeof fetch = fetch) {
    const payload = JSON.stringify({ FromEmailAddress: config.from, Destination: [job.to], Subject: job.subject, Template: { TemplateID: config.templateId, TemplateData: JSON.stringify({ message: job.message }) }, TriggerType: 1 });
    const timestamp = Math.floor(Date.now() / 1000), date = new Date(timestamp * 1000).toISOString().slice(0, 10), scope = date + '/ses/tc3_request';
    const canonical = 'POST\n/\n\ncontent-type:application/json; charset=utf-8\nhost:ses.tencentcloudapi.com\n\ncontent-type;host\n' + hash(payload);
    const signKey = hmac(hmac(hmac('TC3' + config.secretKey, date), 'ses'), 'tc3_request');
    const signature = hmac(signKey, 'TC3-HMAC-SHA256\n' + timestamp + '\n' + scope + '\n' + hash(canonical)).toString('hex');
    const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8', 'X-TC-Action': 'SendEmail', 'X-TC-Version': '2020-10-02', 'X-TC-Region': config.region, 'X-TC-Timestamp': String(timestamp), Authorization: `TC3-HMAC-SHA256 Credential=${config.secretId}/${scope}, SignedHeaders=content-type;host, Signature=${signature}` };
    if (config.token)
        headers['X-TC-Token'] = config.token;
    const response = await transport('https://ses.tencentcloudapi.com', { method: 'POST', headers, body: payload, signal: AbortSignal.timeout(10000) });
    const result = await response.json() as {
        Response?: {
            MessageId?: string;
            Error?: unknown;
        };
    };
    if (!response.ok || result.Response?.Error || !result.Response?.MessageId)
        throw new Error('MAIL_DELIVERY_FAILED');
    return result.Response.MessageId;
}
