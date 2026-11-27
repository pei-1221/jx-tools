import { TableExport } from './TableExport'
import { BarChart } from './BarChart'
import { orderedWidths, type WidthSettings } from './project-ui/table-column-widths'
import { DataPreview } from './DataPreview'
import type { Cell, TableFormat } from './domain/spreadsheet'
import type { DataVersion, SummaryState } from './domain/project'

/** 呈现分组和汇总字段设置并显示统计结果。 */
export function Statistics({
  view,
  columnWidths,
  input,
  state,
  result,
  busy,
  onConfig,
  onCalculate,
  onExport,
  onChartDownload,
}: {
  columnWidths?: WidthSettings
  view: 'statistics' | 'chart'
  input: DataVersion
  state: SummaryState
  result?: DataVersion
  busy: boolean
  onConfig: (patch: Partial<SummaryState['config']>) => void
  onCalculate: () => void
  onExport: (rows: Cell[][], format: TableFormat, widths?: number[]) => void
  onChartDownload: (png: Blob) => void
}) {
  const { group, amount } = state.config
  const rows = result?.rows
  const keys = ['group:' + group, 'sum:' + amount, 'count']
  const groups = rows?.slice(1, -1)
  const canChart =
    groups && groups.length <= 20 && groups.every(/* 检查每项是否满足“长度不大于80”的记录。 */ ([label]) => Array.from(String(label)).length <= 80)
  const columns = (input.rows[0] ?? []).map(/* 从当前工作表表头生成可选的分组和金额字段。 */ (name, index) => (
    <option key={index} value={index}>
      {String(name ?? '') || '无标题'}（第 {index + 1} 列）
    </option>
  ))
  return (
    <section className="card result-card" aria-label="分组汇总">
      <p className="eyebrow">02 · 配置与结果</p>
      <h2>{view === 'chart' ? '柱状图配置' : '分组汇总'}</h2>
      <p className="muted">输入版本：{input.label}。选择两个不同字段，生成结果。</p>
      <div className="configuration-row">
        <label>
          分组列
          <select value={group} disabled={busy} onChange={/* 输入或选择改变时，通知调用方执行 onConfig。 */ (event) => onConfig({ group: event.target.value })}>
            <option value="">请选择</option>
            {columns}
          </select>
        </label>
        <label>
          金额列
          <select
            value={amount}
            disabled={busy}
            onChange={/* 输入或选择改变时，通知调用方执行 onConfig。 */ (event) => onConfig({ amount: event.target.value })}
          >
            <option value="">请选择</option>
            {columns}
          </select>
        </label>
        <button
          type="button"
          disabled={busy || group === '' || amount === '' || group === amount}
          onClick={onCalculate}
        >
          {view === 'chart' ? '生成柱状图' : '计算汇总'}
        </button>
      </div>
      {!rows && (
        <div className="inline-empty">
          <h3>{view === 'chart' ? '把数据变成一张清晰的图' : '汇总结果，一眼看清'}</h3>
          <p>选择字段后点击计算，配置与结果会保存在项目中。</p>
        </div>
      )}
      {rows && view === 'statistics' && (
        <>
          <div className="metric-row">
            <div>
              <span>分组数量</span>
              <strong>
                {rows.length - 2}
                <small> 组</small>
              </strong>
            </div>
            <div>
              <span>金额总计</span>
              <strong>{String(rows.at(-1)?.[1])}</strong>
            </div>
            <div>
              <span>记录数</span>
              <strong>
                {String(rows.at(-1)?.[2])}
                <small> 条</small>
              </strong>
            </div>
          </div>
          <DataPreview rows={rows} columns={columnWidths && {...columnWidths, keys}} />
          <TableExport label="导出汇总为" disabled={busy} onExport={/* 确认导出时，通知调用方执行 onExport。 */ (format) => onExport(rows, format, orderedWidths(keys, columnWidths?.saved))} />
        </>
      )}
      {rows &&
        view === 'chart' &&
        (canChart ? (
          <BarChart groups={groups} busy={busy} onDownload={onChartDownload} />
        ) : (
          <p>柱状图支持最多 20 组，每个类别标签最多 80 字符。请调整分组。</p>
        ))}
    </section>
  )
}
