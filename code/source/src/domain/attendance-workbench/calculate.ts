import { multiTransferDay, checkTransferRest } from './transfer-day.ts'
import { resolveSchedule } from './roster.ts'
import { pickRosterPunches, rosterPunchWindows, rosterSpans } from './roster-segments.ts'
import { unusedPunchReason } from './unused-reason.ts'
import { samePunch, validatePunchOverrides } from './punch-validation.ts'
import type {
  AttendanceSource,
  AttendanceWorkspace,
  DayResult,
  DayStatus,
  SourcePunch,
} from './types.ts'
import { absenceTypes, leaveTypes, normalizeLeaveWorkspace } from './types.ts'
import { isRestDate } from './calendar.ts'
import { dayCountResult } from './day-counts.ts'
import { needsShortenedShiftDeparture, shiftSegments, workSegments, workingIntervals, validateScheduleRecord } from './day-schedule.ts'
import { makeSessions } from './sessions.ts'
import { validateRules, validateSupplements } from './rules.ts'
import { intersect, length, monthDates, seconds, showTime, subtract } from './time.ts'
import type { Interval } from './time.ts'

/* 在所选月逐人逐日计算预期、实记及待核对时长，源表存在问题时先阻止核算。 */
export function calculateWorkbench(
  source: AttendanceSource,
  month: string,
  projectWorkspace: AttendanceWorkspace,
  onlyDates?: string[]
): DayResult[] {
  if (source.issues.length)
    throw Error('导入存在未解决问题，请先修正或确认年月后重新读取。')
  if (!source.employees.length) throw Error('未识别到本月员工，请检查数据源。')
  projectWorkspace = normalizeLeaveWorkspace(projectWorkspace)
  const workspace=projectWorkspace
  validateRules(workspace.rules)
  validatePunchOverrides(workspace)
  const activeNotes = workspace.supplements.filter(/* 本次核算仅应用选定年月的补充登记。 */ (note) =>
    note.date.startsWith(month + '-')
  )
  validateSupplements(activeNotes, source.employees, month)
  const dates = onlyDates ?? monthDates(month)
  const punches = [
    ...source.punches,
    ...activeNotes
      .filter(/* 仅补卡登记产生额外的打卡证据。 */ (n) => n.type === '补卡')
      .map(/* 为补卡保留独立编号与人工来源，便于追溯和撤销。 */ (n) => ({
        id: 'manual:' + n.id,
        employee: n.employee,
        date: n.date,
        seconds: seconds(n.start),
        cell: '人工补卡',
        raw: n.reason,
        manual: true,
      })),
  ]
  const index = new Map<string, SourcePunch[]>()
  for (const p of punches) {
    const key = p.employee + '|' + p.date
    const list = index.get(key) ?? []
    list.push(p)
    index.set(key, list)
  }
  return source.employees.flatMap(/* 为每名员工分别生成整月明细。 */ (employee) =>
    dates.map(/* 按员工与日期隔离证据和补充登记。 */ (date) => {
      const records = (index.get(employee.id + '|' + date) ?? [])
        .slice()
        .sort(/* 同秒卡点按稳定编号排序，便于复算和还原手选结果。 */ (a, b) => a.seconds - b.seconds || a.id.localeCompare(b.id))
      const notes = activeNotes.filter(
        /* 其他员工或其他日期的登记不得参与当日计算。 */
        (n) => n.employee === employee.id && n.date === date
      )
      const schedule = resolveSchedule(projectWorkspace,employee,date)
      if(schedule.issue)throw Error(employee.name+' '+date+' · '+schedule.issue)
      const r=schedule.rules, workspace=projectWorkspace.roster ? {...projectWorkspace,rules:r} : projectWorkspace
      if(r.transferParts && r.transferParts.length>2)return checkTransferRest(multiTransferDay(source,employee,date,r,workspace,calculateWorkbench,dayCountResult),r)
      const baseSegments=shiftSegments(workspace)
      notes.forEach(note=>validateScheduleRecord(workspace,note))
      const segments = schedule.rest ? undefined : schedule.segments
      const windows = segments && rosterPunchWindows(segments, r, baseSegments)
      const punchRanges = windows ? windows.map(window => window.span) : baseSegments
      if (segments) {
        for (const [i, part] of rosterSpans(segments, r).entries()) {
          if (part.kind === 'rest') notes.push({
            id: 'roster-rest:' + i, employee: employee.id, date, type: '休息日确认',
            start: showTime(part.span[0]), end: showTime(part.span[1]), confirmSchedule: true, reason: '指定日期排休'
          })
        }
      }
      const calendarRest = isRestDate(date, r)
      const active = workingIntervals(workspace, calendarRest, notes)
      const rest = !length(active)
      const inactive = baseSegments.flatMap(/* 排除员工当日已确认无需出勤的时段。 */ (segment) => subtract(segment, active))
      const issues: string[] = [],
        statuses: DayStatus[] = []
      const absence = notes.filter(/* 找出可以影响应打卡区间的缺勤或外出登记。 */ (n) =>
        (absenceTypes as readonly string[]).includes(n.type)
      )
      const cuts: Interval[] = [...inactive, ...absence.map(/* 把开始和结束时间统一成当日秒数，以计算时间交集。 */ (n): Interval => [
        seconds(n.start), seconds(n.end),
      ])]
      const selected: (SourcePunch | null)[] = windows
        ? pickRosterPunches(windows, records, r, active.flatMap(interval => subtract(interval, cuts)))
        : [null, null, null, null]
      const leave = absence
        .filter(/* 请假单列，不将外出或旷工算作假期。 */ (n) => n.type !== '外出' && n.type !== '旷工')
        .map(/* 保留获批假的实际起止时间。 */ (n) => [seconds(n.start), seconds(n.end)] as Interval)
      const businessSeconds = rest
        ? 0
        : length(
            active.flatMap(/* 在当日实际排班范围内计算因公外出时数。 */ (segment) =>
              absence
                .filter(/* 只选择因公外出登记参与认可工时。 */ (n) => n.type === '外出')
                .map(/* 扣除排班范围以外的外出时间。 */ (n) =>
                  intersect(segment, [seconds(n.start), seconds(n.end)])
                )
            )
          )
      const leaveByTypeSeconds = Object.fromEntries(
        leaveTypes.map(/* 每类假分别累计，休息日没有应出勤区间时为零。 */ (type) => [
          type,
          rest
            ? 0
            : length(
                active.flatMap(/* 将指定假别与各段有效排班配对。 */ (segment) =>
                  absence
                    .filter(/* 仅汇总正在计算的假别。 */ (n) => n.type === type)
                    .map(/* 假时长只计入与应出勤时段的交集。 */ (n) =>
                      intersect(segment, [seconds(n.start), seconds(n.end)])
                    )
                )
              ),
        ])
      ) as DayResult['leaveByTypeSeconds']
      let workedSeconds = 0,
        lateSeconds = 0,
        earlySeconds = 0,
        confirmedSegments = 0,
        overtimeSeconds = 0
      const sessionMetrics = punchRanges.map(/* 为各段班次单独累计工时、迟到、早退及待核对原因。 */ () => ({
        workedSeconds: 0,
        lateSeconds: 0,
        earlySeconds: 0,
        issues: [] as string[],
      }))
      const eligible = /* 按取卡窗口筛选当天证据，窗口边界按分钟判断。 */ (from: string, to: string) =>
        records.filter(
          /* 接纳窗口首尾分钟内的卡点，保留原始秒数。 */
          (p) =>
            Math.floor(p.seconds / 60) >= Math.floor(seconds(from) / 60) &&
            Math.floor(p.seconds / 60) <= Math.floor(seconds(to) / 60)
        )
      if (!rest) {
        if (!windows) {
          selected[0] = eligible(r.points[0].from, r.points[0].to)[0] ?? null
          selected[3] = eligible(r.points[3].from, r.points[3].to).at(-1) ?? null
        }
        if (!windows && r.mode === 'four') {
          const noon = eligible(r.noonFrom, r.noonTo)
          const morningRemaining = subtract(baseSegments[0], cuts),
            afternoonRemaining = subtract(baseSegments[1], cuts)
          const morningRequired =
            !!morningRemaining.length &&
            morningRemaining.at(-1)![1] === baseSegments[0][1]
          const afternoonRequired =
            !!afternoonRemaining.length &&
            afternoonRemaining[0][0] === baseSegments[1][0]
          if (morningRequired) selected[1] = noon[0] ?? null
          if (afternoonRequired) {
            // When morning is fully excused, select first noon card for afternoon.
            selected[2] = selected[1]
              ? (noon.find(
                  /* 取满足最小间隔的第一张下午上班卡。 */
                  (p) => p.seconds >= selected[1]!.seconds + r.gapMinutes * 60
                ) ?? null)
              : (noon[0] ?? null)
          }
        }
        for (const override of workspace.punchOverrides ?? []) {
          if (override.employee !== employee.id || override.date !== date) continue
          const punch = records.find(/* 用原始证据身份重新匹配手选卡点。 */ (p) => samePunch(p, override.punch))
          const node = windows ? override.node - 4 : override.node
          const expectedKey = windows?.[Math.floor(node / 2)]?.key
          if (override.mode !== r.mode || !punch || node < 0 || node >= selected.length || expectedKey !== override.segmentKey) {
            const message = '手工取卡依据已变更，请重新选择或恢复自动取卡'
            issues.push(message)
            sessionMetrics.forEach(/* 将失效的人工取卡提示写入受影响的分段结果。 */ (metric) => metric.issues.push(message))
            continue
          }
          selected[node] = punch
        }
        const nodePairs = windows ? windows.map((_, i) => [i * 2, i * 2 + 1])
          : r.mode === 'four'
            ? [
                [0, 1],
                [2, 3],
              ]
            : [[0, 3]]
        nodePairs.forEach(/* 对每组上下班卡独立处理缺卡、请假豁免和实记时长。 */ ([i, j], segmentIndex) => {
          const segment = punchRanges[segmentIndex],
            required = subtract(segment, cuts)
          if (sessionMetrics[segmentIndex].issues.length) return
          if (!required.length) {
            selected[i] = selected[j] = null
            return
          }
          const first = required[0][0],
            last = required.at(-1)![1]
          // 两卡制的下午休息或休假仅缩短班次，剩余出勤仍需实际下班卡。
          const shortenedByRestOrLeave = needsShortenedShiftDeparture(r, last, segment[1], notes)
          const waiveIn = first > segment[0],
            waiveOut = last < segment[1] && !shortenedByRestOrLeave
          if (shortenedByRestOrLeave && !selected[j]) {
            // 改短的班次可能落在原下班窗口外，仅自动采用恰在新终点的唯一已核实补卡。
            const verified = records.filter(/* 筛选对应末次打卡时刻的手工记录。 */ p => p.manual && p.seconds === last)
            if (verified.length === 1) selected[j] = verified[0]
          }
          const arrival = selected[i],
            departure = selected[j]
          const reused = [arrival, departure].some(
            /* 检查本段两端的证据是否与其他节点共用。 */
            (p) =>
              p &&
              selected.some(
                /* 排除当前上下班节点本身，检测跨段重复用卡。 */
                (q, k) => k !== i && k !== j && q?.seconds === p.seconds
              )
          )
          const outOfOrder = windows && selected.some((punch, node) => punch && (
            (node < i && arrival && punch.seconds >= arrival.seconds) ||
            (node > j && departure && punch.seconds <= departure.seconds)
          ))
          const sessionLabel = windows ? showTime(segment[0]).slice(0, 5) + ' 班次'
            : r.mode === 'two' ? '班次' : segmentIndex === 0 ? '上午' : '下午'
          if (reused || outOfOrder || (arrival && departure && arrival.seconds >= departure.seconds)) {
            const issue =
              sessionLabel + '取卡冲突或顺序无效'
            issues.push(issue)
            sessionMetrics[segmentIndex].issues.push(issue)
            return
          }
          if ((!arrival && !waiveIn) || (!departure && !waiveOut)) {
            const issue =
              sessionLabel + (shortenedByRestOrLeave && !departure ? '缺卡（缺下班卡）' : '缺卡')
            issues.push(issue)
            sessionMetrics[segmentIndex].issues.push(issue)
            return
          }
          const a = arrival ? Math.max(first, arrival.seconds) : first,
            b = departure ? Math.min(last, departure.seconds) : last
          const worked = length(
            required.map(/* 打卡跨度只与确实应出勤的区间相交，避免把请假计成出勤。 */ (interval) => intersect(interval, [a, b]))
          )
          workedSeconds += worked
          sessionMetrics[segmentIndex].workedSeconds = worked
          confirmedSegments++
          // 只扣本班段内、到岗之前且原本应出勤的已准假秒数，段首已豁免的假期不会重复扣除。
          const arrivalTime = arrival?.seconds ?? first
          const lateWindow = intersect([first, arrivalTime], segment)
          const excused = length(leave.flatMap(/* 逐条裁剪假期与迟到区间。 */ (period) =>
            active.map(/* 跨午休或跨班段的假期只扣与排班重叠的部分。 */ (duty) => intersect(intersect(period, lateWindow), duty))))
          const late = Math.max(0, arrivalTime - first - excused),
            early = Math.max(0, last - (departure?.seconds ?? last))
          const grace = r.graceMinutes * 60
          if (late > grace) {
            sessionMetrics[segmentIndex].lateSeconds =
              r.lateMode === 'scheduled' ? late : late - grace
            lateSeconds += sessionMetrics[segmentIndex].lateSeconds
          }
          if (early > grace) {
            sessionMetrics[segmentIndex].earlySeconds =
              r.earlyMode === 'scheduled' ? early : early - grace
            earlySeconds += sessionMetrics[segmentIndex].earlySeconds
          }
        })
        if (
          !records.length &&
          baseSegments.some(/* 只有当日仍有应出勤区间才提示整日无卡。 */ (s) => subtract(s, cuts).length)
        )
          issues.push('工作日无打卡，需人工核对，不自动认定旷工')
        if (issues.some(/* 识别缺卡异常以便汇总日状态。 */ (s) => s.includes('缺卡') || s.includes('无打卡')))
          statuses.push('缺卡')
        if (lateSeconds) statuses.push('迟到')
        if (earlySeconds) statuses.push('早退')
      }
      const restIssues = baseSegments.map(/* 按每个班段检查尚未确认的休息日卡点及登记。 */ (segment) => {
        const duty = r.mode === 'two' && r.lunch?.enabled
          ? workSegments(r).map(/* 两次卡模式根据午休设置排除非工作餐休。 */ (part) => intersect(segment, part)).filter(/* 忽略与班段没有重叠的区间。 */ ([a, b]) => b > a)
          : [segment]
        const remainingRest = duty.flatMap(/* 找出正常班次内当天无需出勤的部分。 */ (part) => subtract(part, active))
          .flatMap(/* 已批准的休息区间从待人工核对范围扣除。 */ (interval) => subtract(interval, notes
            .filter(/* 只对已明确登记的休息时段免于再次核实。 */ (note) => note.type === '休息日确认')
            .map(/* 把确认休息的时钟时间转换成秒区间。 */ (note): Interval => [seconds(note.start), seconds(note.end)])))
        const hasRest = length(remainingRest) > 0
        const messages: string[] = []
        if (!hasRest) return messages
        if (absence.some(/* 原日历为休息且外出登记未确认改排时提示核对。 */ (n) => !n.confirmSchedule && n.type === '外出'))
          messages.push('休息日登记因公外出，请核对工作日历；不自动计工时或加班')
        if (absence.some(/* 休息时段上的假期登记需核对日历。 */ (n) => !n.confirmSchedule && n.type !== '外出' && n.type !== '旷工'))
          messages.push('休息日登记休假，不计休假时长，请核对工作日历')
        const cards = active.length
          ? records.some(/* 确认当天是否有卡点落在仍需人工审核的休息区间。 */ (p) => remainingRest.some(/* 卡点在区间首尾也属于该区间内证据。 */ ([a, b]) => p.seconds >= a && p.seconds <= b))
          : records.length > 0
        if (cards) messages.push('休息日有打卡，待人工审核')
        return messages
      })
      if (rest) statuses.push('休息')
      issues.push(...new Set(restIssues.flat()))
      for (const note of absence) {
        if (
          !rest &&
          active.some(
            /* 只有与当日有效排班重叠的登记才能改变出勤状态。 */
            (segment) =>
              length([
                intersect(segment, [seconds(note.start), seconds(note.end)]),
              ]) > 0
          )
        )
          statuses.push(note.type as DayStatus)
      }
      for (const note of notes.filter(/* 仅处理明确登记的加班。 */ (n) => n.type === '加班')) {
        const a = seconds(note.start),
          b = seconds(note.end)
        const evidence = records.filter(/* 保留加班登记起止范围内的原始打卡证据。 */ (p) => p.seconds >= a && p.seconds <= b)
        if (
          evidence.length < 2 ||
          evidence[0].seconds === evidence.at(-1)!.seconds
        ) {
          issues.push('登记加班缺少起止打卡依据')
          continue
        }
        const outer: Interval = [evidence[0].seconds, evidence.at(-1)!.seconds]
        // 整日休息不扣班次；休息日只扣个人已确认出勤的部分。常规工作日沿用班次边界，保留两卡制午休口径。
        const excludedFromOvertime = rest ? [] : calendarRest ? active : baseSegments
        const candidate = subtract(intersect([a, b], outer), excludedFromOvertime)
        overtimeSeconds += length(candidate)
        if (outer[0] > a || outer[1] < b)
          issues.push('加班登记与打卡未完整覆盖，仅列有据时长')
        if (length(candidate)) statuses.push('加班')
      }
      if (issues.length) statuses.push('待核对')
      if (!statuses.length) statuses.push('正常')
      const used = new Set(
        selected.filter(/* 剔除未匹配到卡点的排班节点。 */ (p): p is SourcePunch => !!p).map(/* 以原始证据编号判断哪些打卡已经采用。 */ (p) => p.id)
      )
      // 明细保留每个分段独立取卡依据，固定半天汇总沿用既有报表布局。
      const datePunches = windows?.map((window, i) => ({
        key: window.key, parent: window.parent,
        session: makeSessions([window.span], [sessionMetrics[i]], [selected[i * 2], null, null, selected[i * 2 + 1]],
          absence, rest, issues, active, [[]])[0],
      }))
      const parentMetrics = windows ? baseSegments.map((_, parent) => {
        const parts = sessionMetrics.filter((_, i) => windows[i].parent === parent)
        return {
          workedSeconds: parts.reduce((total, part) => total + part.workedSeconds, 0),
          lateSeconds: parts.reduce((total, part) => total + part.lateSeconds, 0),
          earlySeconds: parts.reduce((total, part) => total + part.earlySeconds, 0),
          issues: [...new Set(parts.flatMap(part => part.issues))],
        }
      }) : sessionMetrics
      const parentSelected: (SourcePunch | null)[] = datePunches ? [null, null, null, null] : selected
      if (datePunches) baseSegments.forEach((_, parent) => {
        const parts = datePunches.filter(part => part.parent === parent)
        parentSelected[2 * parent] = parts[0]?.session.selected[0] ?? null
        parentSelected[r.mode === 'two' ? 3 : 2 * parent + 1] = parts.at(-1)?.session.selected[1] ?? null
      })
      const result: DayResult = {
        ...(datePunches && { datePunches }),
        ...(workspace.roster ? {dayRules:r} : {}),
        employee: employee.id,
        date,
        rest,
        workingIntervals: active,
        sessions: makeSessions(
          baseSegments,
          parentMetrics,
          parentSelected,
          absence,
          rest,
          issues,
          active,
          restIssues
        ),
        punches: records,
        selected: parentSelected,
        unused: records
          .filter(/* 保留未采用证据，供核对每次打卡。 */ (p) => !used.has(p.id))
          .map(/* 为每张未采用的卡展示与当日规则相符的原因。 */ (p) => ({
            punch: p,
            reason: windows ? '指定日期分段取卡未采用，可在人工核对中查看原始卡点'
              : unusedPunchReason(p, workspace, selected, active, cuts, notes, calendarRest),
          })),
        statuses: [...new Set(statuses)],
        issues,
        notes,
        expectedSeconds: length(active),
        workedSeconds,
        businessSeconds,
        recognizedSeconds: workedSeconds + businessSeconds,
        leaveByTypeSeconds,
        absenceSeconds: rest
          ? 0
          : length(
              active.flatMap(/* 各应出勤时段分别核算没有出勤义务的登记部分。 */ (s) =>
                absence
                  .filter(/* 因公外出另计认可工时，避免重复扣减。 */ (n) => n.type !== '外出')
                  .map(/* 扣除该条登记落在工作区间外的时间。 */ (n) => intersect(s, [seconds(n.start), seconds(n.end)]))
              )
            ),
        leaveSeconds: rest
          ? 0
          : length(
              active.flatMap(/* 休假累计仅覆盖员工的实际排班。 */ (s) => leave.map(/* 每次已批准的假只取与当前班段的重合部分。 */ (c) => intersect(s, c)))
            ),
        overtimeSeconds,
        lateSeconds,
        earlySeconds,
        confirmedSegments,
        pending: issues.length > 0,
      }
      for (const index of notes.some(/* 标记当天是否有显式排班确认，供报表区分来源。 */ (note) => note.confirmSchedule) ? dayCountResult(result, workspace).pending : []) {
        const session = result.sessions[r.mode === 'four' ? index : 0]
        if (session.pending) continue
        session.pending = true
        session.issues.push('半天天数待确认')
        session.statuses.push('待核对')
        result.pending = true
        if (!result.issues.includes('半天天数待确认')) result.issues.push('半天天数待确认')
        if (!result.statuses.includes('待核对')) result.statuses.push('待核对')
      }
      return checkTransferRest(result,r)
    })
  )
}
