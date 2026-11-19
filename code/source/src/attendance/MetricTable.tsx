import { useState } from 'react'
import type { MetricColumn, MetricReport, MetricValues } from '../domain/attendance-workbench/report-metrics'
import { visibleMetricColumns } from '../domain/attendance-workbench/report-metrics'
import { ReportScroll } from './ReportScroll'
import { DayCalculationHelp } from './DayCalculationHelp'
import './metric-table.css'

/** 按指标层级显示员工报表并处理明细展开。 */
export function MetricTable({ report, filtered, employeeIds, onSelect, kind }: {
  report: MetricReport; filtered: MetricReport; employeeIds: string[]; onSelect?: (id: string) => void; kind: 'days' | 'hours'
}) {
  const [expanded, setExpanded] = useState(false)
  const [opened, setOpened] = useState<string[]>([])
  const columns = visibleMetricColumns(report.columns, expanded, opened)
  /** 根据列和行取得表格单元格的显示内容。 */
  const cell = (row: MetricValues, c: MetricColumn) => {
    const value = row[c.key] ?? '—'
    if (c.key === 'explanation') return <span className={value === '—' ? 'metric-description' : 'metric-description metric-exception-text'} title={String(value)}>{String(value)}</span>
    return <span className={c.anomaly ? Number(value) > 0 ? 'hours-status exception' : 'metric-zero' : undefined}>{String(value)}</span>
  }
  return <>
    <div className="hours-view-options" role="group" aria-label={kind === 'hours' ? '工时表显示选项' : '天数统计显示选项'}>
      <button className="secondary" aria-expanded={expanded} onClick={/* 点击时，更新expanded，更新opened。 */ () => { setExpanded(!expanded); setOpened([]) }}>{expanded ? '收起明细' : '展开明细'}</button>
      <DayCalculationHelp kind={kind} />
    </div>
    <ReportScroll className={(kind === 'hours' ? 'hours-summary-scroll' : 'days-summary-scroll') + ' metric-summary'}>
      <table><thead><tr>{columns.map(/* 转换 列 中的每一项，生成列标题。 */ c => <th key={c.key} className={['metric-heading', c.anomaly ? 'metric-anomaly' : c.tier ? 'metric-tier-' + c.tier : '', c.key === 'explanation' ? 'metric-description-cell' : ''].join(' ')}>
        {report.columns.some(/* 检查是否存在满足“parent等于键且tier等于3”的记录。 */ child => child.parent === c.key && child.tier === 3) ? <button className="metric-heading-toggle" aria-expanded={opened.includes(c.key)} onClick={/* 点击时，更新opened。 */ () => setOpened(opened.includes(c.key) ? opened.filter(/* 保留满足“k不等于键”的记录。 */ k => k !== c.key) : [...opened, c.key])}>{c.label} {opened.includes(c.key) ? '▾' : '▸'}</button> : c.label}
      </th>)}{onSelect && <th>操作</th>}</tr></thead>
      <tbody>{employeeIds.map(/* 按员工顺序匹配指标行，保证展开的明细归到正确员工。 */ id => {
        const row = report.rows.find(/* 查找首个满足“标识等于标识”的记录。 */ r => r.id === id)!
        return <tr key={id}>{columns.map(/* 转换 列 中的每一项，生成数据单元格。 */ c => <td key={c.key} className={c.key === 'explanation' ? 'metric-description-cell' : undefined}>{cell(row, c)}</td>)}{onSelect && <td><button className="review-view-link" onClick={/* 点击时，通知调用方执行 onSelect。 */ () => onSelect(id)}>查看明细</button></td>}</tr>
      })}</tbody>
      <tfoot><tr><td colSpan={3}>当前筛选合计 · {filtered.rows.length}人</td>{columns.slice(3).map(/* 总计行沿用指标列顺序，并单独安排说明列样式。 */ c => <td key={c.key} className={c.key === 'explanation' ? 'metric-description-cell' : undefined}>{cell(filtered.total, c)}</td>)}{onSelect && <td />}</tr></tfoot></table>
    </ReportScroll>
  </>
}
