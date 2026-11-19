import type { Cell } from '../domain/spreadsheet'

/** 收集对指定问题单元格的手工修正。 */
export function CorrectionForm({
  titleId,
  original,
  value,
  error,
  locked,
  onChange,
  onCancel,
  onSubmit,
}: {
  titleId: string
  original: Cell
  value: string
  error?: string
  locked: boolean
  onChange: (value: string) => void
  onCancel: () => void
  onSubmit: () => void
}) {
  return (
    <form className="jx-clean-correction-form" onSubmit={/* 提交表单时，通知调用方执行 onSubmit。 */ (event) => {
      event.preventDefault()
      if (!locked) onSubmit()
    }}>
      <h3 id={titleId}>修正异常值</h3>
      <dl>
        <dt>原值</dt>
        <dd>{original === null || original === '' ? '空白' : String(original)}</dd>
      </dl>
      <label>
        修正后的值
        <input type="text" autoFocus value={value} disabled={locked} aria-invalid={!!error}
          onChange={/* 输入或选择改变时，通知调用方执行 onChange。 */ (event) => onChange(event.currentTarget.value)} />
      </label>
      {error && <p className="jx-clean-error" role="alert">{error}</p>}
      <div className="button-row">
        <button type="button" className="secondary" disabled={locked} onClick={onCancel}>取消</button>
        <button type="submit" disabled={locked}>修正</button>
      </div>
    </form>
  )
}
