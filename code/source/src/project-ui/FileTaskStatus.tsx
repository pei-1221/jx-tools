import './file-task-status.css'

/** Keep task feedback beside its cancel action, outside disabled fieldsets. */
/** 显示当前文件任务的进度、状态和取消入口。 */
export function FileTaskStatus({ message, onCancel, className = '' }: {
  message: string
  onCancel?: () => void
  className?: string
}) {
  return (
    <div className={'file-task-status ' + className}>
      <span role="status">{message}</span>
      {onCancel && <button className="secondary file-task-cancel" type="button" onClick={onCancel}>取消文件处理</button>}
    </div>
  )
}
