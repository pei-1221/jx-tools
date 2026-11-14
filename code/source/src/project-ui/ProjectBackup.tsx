import { useEffect, useRef, useState } from 'react'
import { ToolIcon } from '../ToolIcon'
import type { ProjectSnapshot } from '../domain/project'
import { useDataTask } from '../workers/useDataTask'
import { FileTaskStatus } from './FileTaskStatus'
import { measured } from '../operations/client'

function Password({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const [visible, setVisible] = useState(false)
  return (
    <label>
      {label}
      <span className="project-password">
        <input
          aria-label={label}
          type={visible ? 'text' : 'password'}
          value={value}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="secondary"
          aria-label={visible ? '隐藏' + label : '显示' + label}
          onClick={() => setVisible(!visible)}
        >
          {visible ? '隐藏' : '显示'}
        </button>
      </span>
    </label>
  )
}

function SourceSummary({ project }: { project?: ProjectSnapshot }) {
  if (!project || project.version === 1 || !project.sources) return null
  return (
    <p className="muted">
      包含 {project.sources.length} 份原始文件（含历史）：
      {project.sources.map((source) => source.fileName).join('、')}
    </p>
  )
}

/** Passwords and decrypted snapshots live only for the lifetime of this dialog. */
export function ProjectBackup({
  mode,
  project,
  onClose,
  onRestore,
}: {
  mode: 'backup' | 'restore'
  project?: ProjectSnapshot
  onClose: () => void
  onRestore: (snapshot: ProjectSnapshot) => Promise<void>
}) {
  const { task, processing, cancel } = useDataTask()
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const lock = useRef(false)
  const [encrypted, setEncrypted] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [file, setFile] = useState<{
    name: string
    raw: File
    encrypted: boolean
  }>()
  const [snapshot, setSnapshot] = useState<ProjectSnapshot>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  async function run(task: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function select(selected: File) {
    setFile(undefined)
    setSnapshot(undefined)
    setPassword('')
    setError('')
    await run(async () => {
      const info = await task('inspect', { file: selected })
      setFile({
        name: selected.name,
        raw: selected,
        encrypted: info.mode === 'encrypted',
      })
      if (info.mode === 'plain') setSnapshot(await task('unpack', { file: selected }))
    })
  }
  function download() {
    void run(() => measured('backup', async () => {
      if (!project) throw new Error('请先打开项目。')
      if (encrypted && (!password || password !== confirmation))
        throw new Error('请输入密码，并确保两次输入一致。')
      const payload = await task('pack', { project, password: encrypted ? password : undefined })
      const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = encrypted ? 'jx-encrypted.jx' : 'jx-project.jx'
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      onClose()
    }))
  }
  return (
    <dialog
      ref={dialog}
      className={'project-backup-dialog' + (mode === 'restore' ? ' project-restore-dialog' : '')}
      aria-labelledby="project-dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!lock.current) onClose()
      }}
    >
      <header>
        <h2 id="project-dialog-title">{mode === 'backup' ? '备份项目' : '恢复项目'}</h2>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={onClose}
          aria-label="关闭项目弹窗"
        >
          ×
        </button>
      </header>
      <fieldset disabled={busy}>
        {mode === 'backup' ? (
          <>
            <p>将当前项目及核对记录下载到本机，方便恢复或迁移。V4 备份需使用 V41 或更新版本恢复。</p>
            <div className="project-file-card">
              <span className="project-file-icon">XLS</span>
              <strong>{project?.fileName}</strong>
            </div>
            <SourceSummary project={project} />
            <label className={`backup-choice ${!encrypted ? 'selected' : ''}`}>
              <input
                type="radio"
                name="backup-kind"
                checked={!encrypted}
                onChange={() => setEncrypted(false)}
              />
              <span>
                <strong>普通备份</strong>
                <small>无需密码即可恢复，请妥善保管文件</small>
              </span>
            </label>
            <label className={`backup-choice ${encrypted ? 'selected' : ''}`}>
              <input
                type="radio"
                name="backup-kind"
                checked={encrypted}
                onChange={() => setEncrypted(true)}
              />
              <span>
                <strong>加密备份</strong>
                <small>恢复时需要密码，适合含敏感数据的项目</small>
              </span>
            </label>
            {encrypted && (
              <>
                <Password
                  label="设置密码"
                  value={password}
                  onChange={(value) => {
                    setPassword(value)
                    setError('')
                  }}
                />
                <Password
                  label="确认密码"
                  value={confirmation}
                  onChange={(value) => {
                    setConfirmation(value)
                    setError('')
                  }}
                />
                <p className="muted">密码无法找回，请自行保存。加密仅保护备份文件；恢复后的项目以明文保存在本机浏览器。</p>
              </>
            )}
          </>
        ) : (
          <>
            <input
              ref={picker}
              type="file"
              accept=".jx,.jianxu"
              hidden
              aria-label="选择项目备份文件"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void select(f)
              }}
            />
            <div className="project-file-card">
              <span className="project-restore-icon"><ToolIcon name="folder" /></span>
              <div>
                <strong>{file?.name ?? '选择项目包'}</strong>
                <small>
                  {file
                    ? file.encrypted
                      ? '加密项目包'
                      : '普通项目包'
                    : '支持普通和加密项目包'}
                </small>
              </div>
              <button type="button" className="secondary" onClick={() => picker.current?.click()}>
                {file ? '重新选择' : '选择文件'}
              </button>
            </div>
            {file?.encrypted && !snapshot && (
              <>
                <p>此备份已加密，请输入备份时设置的密码。</p>
                <Password
                  label="备份密码"
                  value={password}
                  onChange={(value) => {
                    setPassword(value)
                    setError('')
                  }}
                />
                <p className="muted">解锁成功后，可核对项目内容再确认恢复。</p>
              </>
            )}
            {snapshot && (
              <>
                <div className="restore-project-summary">
                  <strong>{snapshot.fileName}</strong>
                  <SourceSummary project={snapshot} />
                  <p>将恢复源数据、处理结果、各模块设置及包内核对记录。</p>
                  {snapshot.version !== 4 && <p>旧版备份不含核对记录，恢复后需重新核对。</p>}
                </div>
                <p>恢复后将切换到此项目，并替换本机保存的最近项目。</p>
                {project && (
                  <p className="preview-note">如需保留当前项目，请先取消并备份，再恢复此项目。</p>
                )}
              </>
            )}
          </>
        )}
      </fieldset>
      {error && (
        <p className="project-error" role="alert">
          {error}
        </p>
      )}
      {busy && <FileTaskStatus message="正在处理，请稍候…" onCancel={processing ? cancel : undefined} />}
      <footer>
        {(mode === 'backup' || file) && (
          <button type="button" className="secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
        )}
        {mode === 'backup' ? (
          <button disabled={busy} onClick={download}>
            {encrypted ? '下载加密备份' : '下载普通备份'}
          </button>
        ) : snapshot ? (
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await measured('restore', () => onRestore(snapshot))
                onClose()
              })
            }
          >
            恢复此项目
          </button>
        ) : file?.encrypted ? (
          <button
            disabled={busy || !password}
            onClick={() =>
              void run(async () => {
                setSnapshot(await task('unpack', { file: file.raw, password }))
                setPassword('')
              })
            }
          >
            解锁并继续
          </button>
        ) : (
          <button type="button" disabled>恢复此项目</button>
        )}
      </footer>
    </dialog>
  )
}
