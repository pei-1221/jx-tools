import { useEffect, useMemo, useRef, useState } from 'react'
import './backup-files.css'
import { ToolIcon } from '../ToolIcon'
import { backupFileLabels, backupHistory, backupSelection } from '../domain/backup-selection'
import type { ProjectSnapshot, Tool } from '../domain/project'
import { useDataTask } from '../workers/useDataTask'
import { KeptProjects } from './KeptProjects'
import { projectSummary, type ProjectSpace } from '../domain/local-project'
import { FileTaskStatus } from './FileTaskStatus'

/** 收集项目备份或恢复所需的口令。 */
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
          onChange={/* 输入或选择改变时，通知调用方执行 onChange。 */ (e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="secondary"
          aria-label={visible ? '隐藏' + label : '显示' + label}
          onClick={/* 点击时，更新可见状态。 */ () => setVisible(!visible)}
        >
          {visible ? '隐藏' : '显示'}
        </button>
      </span>
    </label>
  )
}

/** 展示备份涉及的数据源摘要。 */
function SourceSummary({ project }: { project?: ProjectSnapshot }) {
  if (!project || project.version === 1 || !project.sources) return null
  return (
    <p className="muted">
      包含 {project.sources.length} 份原始文件（含历史）：
      {project.sources.map(/* 转换 数据来源 中的每一项，取出fileName。 */ (source) => source.fileName).join('、')}
    </p>
  )
}

/** Passwords and decrypted snapshots live only for the lifetime of this dialog. */
/** 组织项目备份、选包和恢复操作。 */
export function ProjectBackup({
  mode,
  project,
  onClose,
  onRestore, space, onPick, currentSourceId, tool,
}: {
  currentSourceId?: string
  tool?: Tool
  space: ProjectSpace
  onPick: (id: string, name: string) => Promise<void>
  mode: 'backup' | 'restore'
  project?: ProjectSnapshot
  onClose: () => void
  onRestore: (snapshot: ProjectSnapshot) => Promise<void>
}) {
  const { task, processing, cancel } = useDataTask()
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const lock = useRef(false)
  const files = project && project.version !== 1 && project.sources?.length ? project.sources :
    project ? [{id: 'legacy', fileName: project.fileName}] : []
  const currentId = files.find(file => file.id === currentSourceId)?.id ?? files[0]?.id ?? ''
  const [selected, setSelected] = useState<string[]>(() => currentId ? [currentId] : [])
  const omitted = useMemo(() => mode === 'backup' && project ? backupHistory(project, selected).omitted : [], [project, selected, mode])
  const labels = useMemo(() => mode === 'backup' ? backupFileLabels(project) : new Map<string, string>(), [project, mode])
  const ordered = [...files].sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId))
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
  useEffect(/* 同步组件与外部状态，打开模态窗口。 */ () => {
    const node = dialog.current
    node?.showModal()
    return /* 退出当前作用域时，关闭当前资源。 */ () => node?.close()
  }, [])
  /** 统一处理备份或恢复任务的执行状态。 */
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
  /** 选择并预检需要恢复的项目包。 */
  async function select(selected: File) {
    setFile(undefined)
    setSnapshot(undefined)
    setPassword('')
    setError('')
    await run(/* 在任务内执行，开始一次受控的数据操作，更新文件。 */ async () => {
      const info = await task('inspect', { file: selected })
      setFile({
        name: selected.name,
        raw: selected,
        encrypted: info.mode === 'encrypted',
      })
      if (info.mode === 'plain') setSnapshot(await task('unpack', { file: selected }))
    })
  }
  /** 按用户选择的格式和密码在本机生成项目备份。 */
  function download() {
    void run(/* 生成项目包并触发本地下载，操作通过统一任务状态反馈。 */ async () => {
      if (!project) throw new Error('请先打开项目。')
      if (encrypted && (!password || password !== confirmation))
        throw new Error('请输入密码，并确保两次输入一致。')
      const payload = await task('pack', { project: backupSelection(project, selected, currentId, tool), password: encrypted ? password : undefined })
      const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = encrypted ? 'jx-encrypted.jx' : 'jx-project.jx'
      a.click()
      window.setTimeout(/* 下载启动后释放备份文件的临时地址。 */ () => URL.revokeObjectURL(url), 1000)
      onClose()
    })
  }
  const current = mode === 'restore' && project ? projectSummary(project) : undefined
  return (
    <dialog
      ref={dialog}
      className={'project-backup-dialog' + (mode === 'restore' ? ' project-restore-dialog' : '')}
      aria-labelledby="project-dialog-title"
      onCancel={/* 取消时，通知调用方执行 onClose。 */ (e) => {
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
            <div className="backup-file-heading"><h3>选择文件</h3><small aria-live="polite">已选 {selected.length} 个</small></div>
            <div className="backup-file-list">{ordered.map(file => <label key={file.id}>
              <input type="checkbox" checked={selected.includes(file.id)} onChange={event => {
                const checked = event.target.checked
                setSelected(previous => checked ? [...previous, file.id] : previous.filter(id => id !== file.id))
                setError('')
              }}/>
              <strong>{file.fileName}</strong><small>{file.id === currentId ? '当前文件' : labels.get(file.id) ?? '项目文件'}</small>
            </label>)}</div>
            {omitted.length > 0 && <div role="status"><p>{omitted.join('；')}。</p><p>按当前选择下载会略过这些结果和后续版本。勾选引用文件可一并备份。</p></div>}
            <h3>备份方式</h3>
            <label className={`backup-choice ${!encrypted ? 'selected' : ''}`}>
              <input
                type="radio"
                name="backup-kind"
                checked={!encrypted}
                onChange={/* 输入或选择改变时，更新encrypted为假。 */ () => setEncrypted(false)}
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
                onChange={/* 输入或选择改变时，更新encrypted为真。 */ () => setEncrypted(true)}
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
                  onChange={/* 输入或选择改变时，更新密码，更新错误信息为“”。 */ (value) => {
                    setPassword(value)
                    setError('')
                  }}
                />
                <Password
                  label="确认密码"
                  value={confirmation}
                  onChange={/* 输入或选择改变时，更新confirmation，更新错误信息为“”。 */ (value) => {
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
            {current && <div className="restore-entry restore-current">
              <div><span>当前打开</span><strong>{current.title}</strong><small>{current.detail}</small></div>
            </div>}
            {space.owner && <KeptProjects key={space.generation} space={space}
              pick={(id, name) => void run(() => onPick(id, name))} />}
            <input
              ref={picker}
              type="file"
              accept=".jx,.jianxu"
              hidden
              aria-label="选择项目备份文件"
              onChange={/* 输入或选择改变时，选择并预检需要恢复的项目包。 */ (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void select(f)
              }}
            />
            <button type="button" className="restore-file-link" onClick={() => picker.current?.click()}>
              {file ? '重新选择备份文件' : '从备份文件恢复'}
            </button>
            {file && <div className="project-file-card">
              <span className="project-restore-icon"><ToolIcon name="folder" /></span>
              <div><strong>{file.name}</strong><small>{file.encrypted ? '加密项目包' : '普通项目包'}</small></div>
            </div>}
            {file?.encrypted && !snapshot && (
              <>
                <p>此备份已加密，请输入备份时设置的密码。</p>
                <Password
                  label="备份密码"
                  value={password}
                  onChange={/* 输入或选择改变时，更新密码，更新错误信息为“”。 */ (value) => {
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
      {(mode === 'backup' || file) && <footer>
        {(mode === 'backup' || file) && (
          <button type="button" className="secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
        )}
        {mode === 'backup' ? (
          <button disabled={busy || !selected.length} onClick={download}>
            {encrypted ? '下载加密备份' : '下载普通备份'}
          </button>
        ) : snapshot ? (
          <button
            disabled={busy}
            onClick={/* 点击时，统一处理备份或恢复任务的执行状态。 */ () =>
              void run(/* 在任务内执行，通知调用方执行 onRestore，通知调用方执行 onClose。 */ async () => {
                await onRestore(snapshot)
                onClose()
              })
            }
          >
            恢复此项目
          </button>
        ) : file?.encrypted ? (
          <button
            disabled={busy || !password}
            onClick={/* 点击时，统一处理备份或恢复任务的执行状态。 */ () =>
              void run(/* 在任务内执行，更新snapshot，开始一次受控的数据操作。 */ async () => {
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
      </footer>}
    </dialog>
  )
}
