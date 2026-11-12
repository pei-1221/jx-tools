import type { Rules, SourcePunch, Supplement } from './types.ts'
import { attendanceLabel } from './types.ts'
import { seconds } from './time.ts'

export function unusedPunchReason(
  punch: SourcePunch, r: Rules, selected: (SourcePunch | null)[],
  rest: boolean, notes: Supplement[]
): string {
  if (selected.some((p) => p?.seconds === punch.seconds))
    return '相同时间重复打卡，保留原记录'
  if (rest) return notes.some((note) => note.type === '休息日确认')
    ? '对应时段已确认休息，不计打卡工时，保留原记录'
    : '休息日打卡待人工审核，保留原记录'
  if (r.mode === 'four' && selected[1] && punch.seconds > selected[1].seconds &&
      punch.seconds < selected[1].seconds + r.gapMinutes * 60)
    return '不足中午最小间隔'
  const minute = Math.floor(punch.seconds / 60)
  const windows = [
    { from: r.points[0].from, to: r.points[0].to, node: 0, label: '上班', order: '更早' },
    ...(r.mode === 'four' ? [{ from: r.noonFrom, to: r.noonTo, node: 1, label: '中午', order: '符合间隔的' }] : []),
    { from: r.points[3].from, to: r.points[3].to, node: 3, label: '下班', order: '更晚' },
  ]
  const eligible = windows.filter((w) => minute >= Math.floor(seconds(w.from) / 60) &&
    minute <= Math.floor(seconds(w.to) / 60))
  if (!eligible.length) return '不在取卡窗口内（' +
    windows.map((w) => w.label + ' ' + w.from + '—' + w.to).join('；') + '），保留原记录'
  const replaced = eligible.find((w) => selected[w.node])
  if (replaced) return '已采用窗口内' + replaced.order + replaced.label + '卡，保留本条记录'
  const covered = notes.find((note) => note.type !== '补卡' &&
    punch.seconds >= seconds(note.start) && punch.seconds <= seconds(note.end))
  if (covered) return '对应时段已登记' + attendanceLabel(covered.type) + '，不重复计打卡工时，保留原记录'
  return '未匹配到本次应核对的打卡节点，保留原记录'
}
