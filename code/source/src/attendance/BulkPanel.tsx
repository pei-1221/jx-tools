import { BulkAttendanceDialog } from './BulkAttendanceDialog'
import { useRef, useState } from 'react'
import { DataPreview } from '../DataPreview'
import { useDataTask } from '../workers/useDataTask'
import { FileTaskStatus } from '../project-ui/FileTaskStatus'
import {
  applyBulk,
  bulkErrorTables,
  bulkTemplate,
  workspaceKey,
} from '../domain/attendance-bulk'
import type { BulkBinding, BulkPreview } from '../domain/attendance-bulk'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  DayResult,
} from '../domain/attendance-workbench/types'

/** 将批量处理生成的文件交给浏览器下载。 */
function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(
    new Blob([Uint8Array.from(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(/* 下载启动后释放模板或错误清单的临时地址。 */ () => URL.revokeObjectURL(url), 1000)
}
/** 处理模板下载、批量文件预检和确认写入。 */
export function BulkPanel({
  open,
  binding,
  source,
  results,
  workspace,
  busy,
  onChange,
}: {
  open: boolean
  binding: BulkBinding
  source: AttendanceSource
  results: DayResult[]
  workspace: AttendanceWorkspace
  busy: boolean
  onChange: (w: AttendanceWorkspace) => Promise<void>
}) {
  const { task, processing, cancel } = useDataTask()
  const input = useRef<HTMLInputElement>(null),
    lock = useRef(false)
  const [preview, setPreview] = useState<BulkPreview>(),
    [failure, setFailure] = useState(''),
    [message, setMessage] = useState(''),
    [working, setWorking] = useState(false),
    [applied, setApplied] = useState(false),
    [confirmOpen, setConfirmOpen] = useState(false),
    [showOriginal, setShowOriginal] = useState(false)
  const stale =
    !!preview &&
    (preview.stateKey !== workspaceKey(workspace) ||
      JSON.stringify(preview.binding) !== JSON.stringify(binding))
  /** 统计指定状态的预检记录数。 */
  const count = (status: string) =>
    preview?.rows.filter(/* 保留满足“状态等于状态”的记录。 */ (r) => r.status === status).length ?? 0
  /** 按当前项目、数据源、月份和规则生成补充登记模板。 */
  async function exportTemplate() {
    if (lock.current || busy) return
    lock.current = true
    setWorking(true)
    setFailure('')
    try {
      download(
        await task('exportTables', { tables: await bulkTemplate(binding, source, results, workspace) }),
        `JX异常与补充模板_${binding.month}.xlsx`
      )
    } catch (c) {
      setFailure(c instanceof Error ? c.message : '导出模板失败。')
    } finally {
      lock.current = false
      setWorking(false)
    }
  }
  /** 读取文件并得到逐行检查结果。 */
  async function read(file?: File) {
    if (!file || lock.current || busy) return
    lock.current = true
    setWorking(true)
    setPreview(undefined)
    setShowOriginal(false)
    setMessage('')
    setFailure('')
    setApplied(false)
    try {
      const result = await task('bulk', { file, args: [binding, source, workspace] })
      setPreview(result)
      setConfirmOpen(result.rows.some(/* 检查是否存在满足“状态不等于“跳过””的记录。 */ r => r.status !== '跳过') && result.rows.filter(/* 保留满足“状态不等于“跳过””的记录。 */ r => r.status !== '跳过').every(/* 检查每项是否满足“r.raw[5]等于“确认出勤””的记录。 */ r => r.raw[5] === '确认出勤'))
    } catch (c) {
      setFailure(c instanceof Error ? c.message : '无法读取模板。')
    } finally {
      lock.current = false
      setWorking(false)
      if (input.current) input.current.value = ''
    }
  }
  /** 确认并保存通过检查的记录。 */
  async function save(partial: boolean, selectedRows?: number[]) {
    if (!preview || lock.current || busy || stale || applied) return
    lock.current = true
    setWorking(true)
    setFailure('')
    try {
      const chosen = selectedRows ? { ...preview, rows: preview.rows.filter(/* 保留满足“selectedRows包含行”的记录。 */ r => selectedRows.includes(r.row)) } : preview
      const next = applyBulk(chosen, workspace, source, partial)
      await onChange(next)
      if (selectedRows) setPreview(chosen)
      setApplied(true)
      setConfirmOpen(false)
      setMessage(
        `已保存 ${chosen.rows.filter(/* 保留满足“状态等于“通过””的记录。 */ r => r.status === '通过').length} 条补充记录并更新考勤；${count('重复')} 条重复已跳过，${count('错误')} 条错误未保存。`
      )
    } catch (c) {
      setFailure(
        c instanceof Error
          ? c.message
          : '保存失败，整批未保存，校验明细已保留。'
      )
    } finally {
      lock.current = false
      setWorking(false)
    }
  }
  /** 导出带失败原因的核对清单。 */
  async function exportErrors() {
    if (!preview || lock.current || busy) return
    lock.current = true
    setWorking(true)
    setFailure('')
    try {
      download(await task('exportTables', { tables: bulkErrorTables(preview) }), `JX补充错误明细_${binding.month}.xlsx`)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '导出失败。')
    } finally { lock.current = false; setWorking(false) }
  }
  return (
    <section
      className="bulk-panel card"
      id="attendance-bulk-panel"
      aria-label="批量补充考勤"
      hidden={!open}
    >
      <div className="bulk-toolbar">
        <h2>批量处理异常</h2>
        <div className="button-row">
          <button
            className="secondary"
            disabled={busy || working}
            onClick={/* 点击时，生成当前规则使用的批量导入模板。 */ () => void exportTemplate()}
          >
            导出异常与补充模板
          </button>
          <button
            className="secondary"
            disabled={busy || working}
            onClick={/* 点击时，触发控件操作。 */ () => input.current?.click()}
          >
            导入批量补充
          </button>
          <input
            hidden
            ref={input}
            type="file"
            accept=".xlsx,.xls"
            aria-label="选择批量补充模板"
            onChange={/* 输入或选择改变时，读取文件并得到逐行检查结果。 */ (e) => void read(e.target.files?.[0])}
          />
        </div>
        <p>填写模板后导入，核对校验结果再保存。</p>
      </div>
      {working && <FileTaskStatus message="正在校验或保存，请稍候…" onCancel={processing ? cancel : undefined} />}
      {failure && (
        <p role="alert" className="rule-error">
          {failure}
        </p>
      )}
      {message && (
        <p role="status" className="record-save-success">
          {message}
        </p>
      )}
      {preview && confirmOpen && <BulkAttendanceDialog preview={preview} busy={busy || working} stale={stale} error={failure}
        onSave={/* 确认保存时，确认并保存通过检查的记录。 */ rows => save(true, rows)} onClose={/* 窗口关闭后，更新confirmOpen为假。 */ () => setConfirmOpen(false)} />}
      {preview && (
        <div className="bulk-review">
          {!applied && preview.rows.filter(/* 保留满足“状态不等于“跳过””的记录。 */ r => r.status !== '跳过').every(/* 检查每项是否满足“r.raw[5]等于“确认出勤””的记录。 */ r => r.raw[5] === '确认出勤') && <button className="secondary" disabled={busy || working || stale} onClick={/* 点击时，更新confirmOpen为真。 */ () => setConfirmOpen(true)}>查看出勤确认预览</button>}
          <div className="bulk-counts">
            通过 <b>{count('通过')}</b> 条 · 重复 <b>{count('重复')}</b> 条 ·
            错误 <b>{count('错误')}</b> 条 · 空白跳过 <b>{count('跳过')}</b> 行
          </div>
          {stale && !applied && !working && (
            <p role="alert" className="rule-error">
              考勤数据或规则已变化，请重新选择文件校验。本次尚未保存。
            </p>
          )}
          {!!count('错误') && !applied && (
            <p className="bulk-warning">
              存在错误，默认整批不保存。请修正重导，或明确选择仅保存通过项；错误记录不会自动导入。
            </p>
          )}
          {preview.rows.some(row => row.originalType) && <label>
            <input type="checkbox" checked={showOriginal} onChange={event => setShowOriginal(event.target.checked)} /> 查看导入原文
          </label>}
          <DataPreview
            pageSize={20}
            rows={[
              [
                'Excel行号',
                '状态',
                '错误或重复明细',
                '工号',
                '姓名',
                '日期',
                '当天问题',
                '原始打卡',
                '类型',
                ...(showOriginal ? ['导入原文'] : []),
                '开始时间',
                '结束时间',
                '核实依据／原因',
                '预计变化',
              ],
              ...preview.rows
                .filter(/* 保留满足“状态不等于“跳过””的记录。 */ (r) => r.status !== '跳过')
                .map(/* 整理待核对的批量行，保留原始填写内容。 */ (r) => [
                  r.row,
                  applied && r.status === '通过' ? '已保存' : r.status,
                  r.errors.join('；') ||
                    (applied ? '已保存并更新考勤' : '校验通过，等待确认保存'),
                  ...r.raw.slice(0, 6),
                  ...(showOriginal ? [r.originalType ?? r.raw[5] ?? ''] : []),
                  ...r.raw.slice(6, 9),
                  r.effect ?? '',
                ]),
            ]}
          />
          <div className="button-row">
            <button
              disabled={
                busy ||
                working ||
                stale ||
                applied ||
                !!count('错误') ||
                !count('通过')
              }
              onClick={/* 点击时，确认并保存通过检查的记录。 */ () => void save(false)}
            >
              确认批量保存并更新考勤
            </button>
            {!!count('错误') && (
              <button
                className="secondary"
                disabled={busy || working || stale || applied || !count('通过')}
                onClick={/* 点击时，确认并保存通过检查的记录。 */ () => void save(true)}
              >
                仅保存通过的 {count('通过')} 条
              </button>
            )}
            {(!!count('错误') || !!count('重复')) && (
              <button
                className="secondary"
                disabled={working}
                onClick={/* 点击时，导出带失败原因的核对清单。 */ () => void exportErrors()}
              >
                下载错误明细与修正模板
              </button>
            )}
          </div>
          <p className="muted">
            保存前会再校验；一旦本地保存失败，本次选中的全部记录和结果一起回滚。单次最多2000条补充记录，文件不超过50 MiB。
          </p>
        </div>
      )}
    </section>
  )
}
