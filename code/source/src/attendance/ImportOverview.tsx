import { useState } from 'react'
import { DataPreview } from '../DataPreview'
import type { DataVersion } from '../domain/project'
import type {
  AttendanceSource,
  ImportIssue,
} from '../domain/attendance-workbench/types'
import { showTime } from '../domain/attendance-workbench/time'

export function ImportOverview({
  input,
  source,
  month,
  onClean,
  busy,
}: {
  input: DataVersion
  source: AttendanceSource
  month: string
  onClean: () => void
  busy: boolean
}) {
  const [issue, setIssue] = useState<ImportIssue>()
  const [full, setFull] = useState(false)
  const [employee, setEmployee] = useState('')
  const groups = new Map<string, typeof source.punches>()
  for (const punch of source.punches) {
    const key = punch.employee + '|' + punch.date
    groups.set(key, [...(groups.get(key) ?? []), punch])
  }
  const rowNumber = issue
    ? Number(
        issue.cell.match(/第\s*(\d+)\s*行/)?.[1] ??
          issue.cell.match(/\$?[A-Z]+\$?(\d+)/)?.[1]
      )
    : 0
  const originalRow = rowNumber ? input.rows[rowNumber - 1] : undefined
  return (
    <section className="import-overview">
      <h2>核对识别结果</h2>
      <p className="muted">
        确认员工、月份与原始记录是否读取完整。班次异常将在确认规则后判断。
      </p>
      <div className="import-overview-metrics">
        {[
          ['考勤月份（用户确认）', month],
          ['员工', source.employees.length + ' 人'],
          [
            '部门',
            new Set(source.employees.map((e) => e.department).filter(Boolean))
              .size + ' 个',
          ],
          ['原始打卡', source.punches.length + ' 条'],
          ['读取问题', source.issues.length + ' 项'],
        ].map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {!source.employees.length && (
        <p className="import-warning">
          所选月份未识别到员工，请核对考勤年月、字段映射及完整原表。
        </p>
      )}
      {!!source.issues.length && (
        <>
          <p className="import-warning" role="alert">
            有 {source.issues.length}{' '}
            项读取问题，请核对原文件。未识别内容不会作为有效打卡参与计算。
          </p>
          <div className="table-scroll import-issues">
            <table>
              <thead>
                <tr>
                  <th>位置</th>
                  <th>原始内容</th>
                  <th>问题</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {source.issues.map((item, index) => (
                  <tr key={index}>
                    <td>{item.cell}</td>
                    <td>{item.raw || '请查看原始行'}</td>
                    <td>{item.message}</td>
                    <td>
                      <button
                        className="review-view-link"
                        disabled={busy}
                        onClick={() => setIssue(item)}
                      >
                        定位原记录
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="secondary" disabled={busy} onClick={onClean}>
            修正源数据
          </button>
        </>
      )}
      {issue && (
        <div className="import-located" role="status">
          <strong>
            原记录位置：{input.sheetName} · {issue.cell}
          </strong>
          <p>
            {issue.message}；原始内容：{issue.raw || '见下方原始行'}
          </p>
          {originalRow ? (
            <DataPreview
              rows={[
                originalRow.map((_, i) => '第' + (i + 1) + '列'),
                originalRow,
              ]}
            />
          ) : (
            <p>请按上述位置在完整原表中核对。</p>
          )}
        </div>
      )}
      <div className="import-preview-heading">
        <h3>原始数据预览</h3>
        <label>
          员工
          <select
            aria-label="预览员工"
            value={employee}
            onChange={(e) => setEmployee(e.target.value)}
          >
            <option value="">全部</option>
            {source.employees.map((e) => (
              <option value={e.id} key={e.id}>
                {e.name}（{e.id}）
              </option>
            ))}
          </select>
        </label>
        <button className="secondary" onClick={() => setFull(!full)}>
          {full ? '收起完整原表' : '查看完整原表'}
        </button>
      </div>
      <DataPreview
        pageSize={10}
        rows={[
          ['工号', '姓名', '部门', '日期', '全部原始打卡（不去重）'],
          ...[...groups.values()]
            .filter((punches) => !employee || punches[0].employee === employee)
            .map((punches) => {
              const first = punches[0],
                person = source.employees.find((e) => e.id === first.employee)!
              return [
                person.id,
                person.name,
                person.department,
                first.date,
                punches
                  .map((p) => showTime(p.seconds) + ' [' + p.cell + ']')
                  .join('；'),
              ]
            }),
        ]}
      />
      <p className="muted">
        预览按员工日期整理有效读取记录，重复打卡全部保留；空白、无法识别内容及原始表格结构请查看完整原表。
      </p>
      {full && <DataPreview rows={input.rows} pageSize={20} />}
    </section>
  )
}
