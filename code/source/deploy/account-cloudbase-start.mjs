import process from 'node:process'
import { Buffer } from 'node:buffer'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

/** 已定稿的两份文本可随包提供，也可由私有版本配置成对注入。账号入口统一校验正文。 */
const terms = process.env.JX_ACCOUNT_TERMS_GZIP_BASE64
const privacy = process.env.JX_ACCOUNT_PRIVACY_GZIP_BASE64
if (terms || privacy) {
  if (!terms || !privacy) throw Error('须同时提供用户协议与隐私政策。')
  const directory = await mkdtemp(join(tmpdir(), 'jx-account-legal-'))
  for (const [field, value] of [['TERMS', terms], ['PRIVACY', privacy]]) {
    const body = gunzipSync(Buffer.from(value, 'base64'), { maxOutputLength: 256 * 1024 })
    const path = join(directory, field.toLowerCase() + '.md')
    await writeFile(path, body, { mode: 0o600 })
    process.env['JX_ACCOUNT_' + field + '_FILE'] = path
  }
}
await import('./server/user-account/start.ts')
