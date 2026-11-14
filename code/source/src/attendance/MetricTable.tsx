import { useState } from 'react'
import type { MetricColumn, MetricReport, MetricValues } from '../domain/attendance-workbench/report-metrics'
import { visibleMetricColumns } from '../domain/attendance-workbench/report-metrics'
import { ReportScroll } from './ReportScroll'
import { DayCalculationHelp } from './DayCalculationHelp'
import './metric-table.css'

export function MetricTable({ report, filtered, employeeIds, onSelect, kind }: {
  report: MetricReport; filtered: MetricReport; employeeIds: string[]; onSelect?: (id: string) => void; kind: 'days' | 'hours'
}) {
  const [expanded, setExpanded] = useState(false)
  const [opened, setOpened] = useState<string[]>([])
  const columns = visibleMetricColumns(report.columns, expanded, opened)
  const cell = (row: MetricValues, c: MetricColumn) => {
    const value = row[c.key] ?? '—'
    if (c.key === 'explanation') return <span className={value === '—' ? 'metric-description' : 'metric-description metric-exception-text'} title={String(value)}>{String(value)}</span>
    return <span className={c.anomaly ? Number(value) > 0 ? 'hours-status exception' : 'metric-zero' : undefined}>{String(value)}</span>
  }
  return <>
    <div className="hours-view-options" role="group" aria-label={kind === 'hours' ? '工时表显示选项' : '天数统计显示选项'}>
      <button className="secondary" aria-expanded={expanded} onClick={() => { setExpanded(!expanded); setOpened([]) }}>{expanded ? '收起明细' : '展开明细'}</button>
      <DayCalculationHelp kind={kind} />
    </div>
    <ReportScroll className={(kind === 'hours' ? 'hours-summary-scroll' : 'days-summary-scroll') + ' metric-summary'}>
      <table><thead><tr>{columns.map(c => <th key={c.key} className={['metric-heading', c.anomaly ? 'metric-anomaly' : c.tier ? 'metric-tier-' + c.tier : '', c.key === 'explanation' ? 'metric-description-cell' : ''].join(' ')}>
        {report.columns.some(child => child.parent === c.key && child.tier === 3) ? <button className="metric-heading-toggle" aria-expanded={opened.includes(c.key)} onClick={() => setOpened(opened.includes(c.key) ? opened.filter(k => k !== c.key) : [...opened, c.key])}>{c.label} {opened.includes(c.key) ? '▾' : '▸'}</button> : c.label}
      </th>)}{onSelect && <th>操作</th>}</tr></thead>
      <tbody>{employeeIds.map(id => {
        const row = report.rows.find(r => r.id === id)!
        return <tr key={id}>{columns.map(c => <td key={c.key} className={c.key === 'explanation' ? 'metric-description-cell' : undefined}>{cell(row, c)}</td>)}{onSelect && <td><button className="review-view-link" onClick={() => onSelect(id)}>查看明细</button></td>}</tr>
      })}</tbody>
      <tfoot><tr><td colSpan={3}>当前筛选合计 · {filtered.rows.length}人</td>{columns.slice(3).map(c => <td key={c.key} className={c.key === 'explanation' ? 'metric-description-cell' : undefined}>{cell(filtered.total, c)}</td>)}{onSelect && <td />}</tr></tfoot></table>
    </ReportScroll>
  </>
}
