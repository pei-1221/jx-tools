import type { ProjectSnapshot } from './project.ts'
import { checkFileSize } from './resource-limits.ts'
import { checkPackageBudget } from './package-budget.ts'
import { validateProject } from './project-validation.ts'

const legacyFormat = 'jianxu-project-v1'
const formatFor = (version: number) => version === 1 ? legacyFormat : `jx-project-v${version}`
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

function encode(bytes: Uint8Array): string {
  let binary = ''
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
  }
  return btoa(binary)
}

function decode(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export async function packProject(project: ProjectSnapshot, password?: string): Promise<string> {
  validateProject(project)
  const format =
    formatFor(project.version)
  const payload = JSON.stringify({
    ...project,
    bytes: encode(project.bytes),
    ...((project.version === 3 || project.version === 4)
      ? { sources: project.sources!.map((source) => ({ ...source, bytes: encode(source.bytes) })) }
      : {}),
  })
  if (password === undefined) return JSON.stringify({ format, mode: 'plain', payload })
  if (!password) throw new Error('请输入项目包密码。')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await derive(password, salt),
    encoder.encode(payload)
  )
  return JSON.stringify({
    format,
    mode: 'encrypted',
    salt: encode(salt),
    iv: encode(iv),
    payload: encode(new Uint8Array(cipher)),
  })
}

/** Inspect public metadata only; full validation still precedes any project write. */
export function inspectPackage(text: string): { mode: 'plain' | 'encrypted' } {
  checkFileSize(new Blob([text]).size, true)
  let envelope
  try {
    envelope = JSON.parse(text)
  } catch {
    throw new Error('无法识别项目包，请选择有效的项目备份文件。')
  }
  if (
    ![legacyFormat, 'jx-project-v2', 'jx-project-v3', 'jx-project-v4'].includes(envelope?.format) ||
    typeof envelope.payload !== 'string'
  )
    throw new Error('无法识别项目包。')
  if (envelope.mode !== 'plain' && envelope.mode !== 'encrypted')
    throw new Error('不支持该项目包类型。')
  return { mode: envelope.mode }
}

export async function unpackProject(text: string, password?: string): Promise<ProjectSnapshot> {
  checkFileSize(new Blob([text]).size, true)
  const envelope = JSON.parse(text)
  if (
    ![legacyFormat, 'jx-project-v2', 'jx-project-v3', 'jx-project-v4'].includes(envelope?.format) ||
    typeof envelope.payload !== 'string'
  )
    throw new Error('无法识别项目包。')
  let payload = envelope.payload
  if (envelope.mode === 'encrypted') {
    if (!password) throw new Error('请输入项目包密码。')
    try {
      const salt = decode(envelope.salt)
      const iv = decode(envelope.iv)
      if (salt.length !== 16 || iv.length !== 12) throw new Error('参数无效。')
      const bytes = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        await derive(password, salt),
        decode(payload)
      )
      payload = decoder.decode(bytes)
    } catch {
      throw new Error('密码错误或加密项目包已损坏。')
    }
  } else if (envelope.mode !== 'plain') {
    throw new Error('不支持该项目包类型。')
  }
  const project = JSON.parse(payload)
  if (!project || typeof project.bytes !== 'string') throw new Error('项目包内容无效。')
  if (
    (project.version === 3 || project.version === 4) &&
    (!Array.isArray(project.sources) ||
      !project.sources.every(
        (source: { bytes?: unknown } | null) => source && typeof source.bytes === 'string'
      ))
  )
    throw new Error('原始文件清单无效。')
  const snapshot = {
    ...project,
    bytes: decode(project.bytes),
    ...((project.version === 3 || project.version === 4)
      ? {
          sources: project.sources.map(
            (source: { id: string; fileName: string; bytes: string }) => ({
              ...source,
              bytes: decode(source.bytes),
            })
          ),
        }
      : {}),
  }
  validateProject(snapshot)
  checkPackageBudget(snapshot)
  if (
    envelope.format !==
    formatFor(snapshot.version)
  )
    throw new Error('项目包版本不匹配。')
  return snapshot
}
