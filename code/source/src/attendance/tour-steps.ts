/** Read-only UI guidance. Selectors never trigger business actions. */
export type TourStep = { target: string; title: string; text: string; action?: boolean }
/** 定义引导目标、步骤说明及其关联页面。 */
const step = (target: string, title: string, text: string, action = false): TourStep => ({ target, title, text, action })
export const attendanceTours = {
  entry: [
    step('.project-import-zone', '导入考勤文件', '点击“选择文件”，选择打卡机导出的 XLSX、XLS 或 CSV。文件读取成功后，再确认工作表和考勤年月。', true),
    step('.project-actions', '已有项目可以继续', '已有备份时点击“恢复项目”；本设备有最近项目时可直接继续。恢复成功后，从项目当前所在页面继续核对。'),
  ],
  import: [
    step('.project-source-version', '选择考勤工作表', '一个文件有多张表时，先选本次要处理的考勤工作表。切换后请重新核对识别结果。'),
    step('.month-picker', '确认考勤年月', '选择这份记录所属的年份和月份。员工区块月表只有日号，年月必须与原始文件一致。'),
    step('.attendance-stage-0 .configuration-row', '对应原表字段', '通用表先选数据结构，再对应员工、日期与打卡时间列。每日上下班表分别对应上班、下班列；时间已含日期时，可使用相应选项。'),
    step('.import-overview-metrics', '核对识别数量', '检查月份、员工人数、部门和原始打卡条数。有读取问题时，先定位原记录并修正，不能直接进入计算。'),
    step('.import-preview-heading', '抽查原始记录', '按员工查看日期和打卡时间；需要核对空白或原表结构时，点击“查看完整原表”。导入不会自动删除重复打卡。'),
    step('.attendance-stage-0 > .card > .button-row', '进入规则设置', '确认员工、月份与原始记录读取完整后，点击“下一步：确认规则”。按钮不可用时，先处理上方读取问题。', true),
  ],
  rules: [
    step('.rule-mode', '选择打卡方式', '全天上下班各打一次，选择“两次打卡”；上午、下午分别上下班，选择“四次打卡”。按实际制度选择。'),
    step('.rule-shifts', '填写班次时间', '按 24 小时制填写常规上下班时间。四次打卡分别填写上午和下午班次。'),
    step('.ar-page .rr-list', '核对本月排班', '在“考勤排班设置”点“新增规则”，或到已有行点“复制”“编辑”“删除”。“排班方案”保存和套用常规工作日、每周重复规则，指定日期和临时调班保留在本月项目。'),
    step('.rule-lunch', '设置工时不计午休', '两次打卡且午休不计工时时，开启开关并填写午休开始、结束时间。关闭时按完整班次计时；四次打卡使用两个班次之间的间隔。'),
    step('.rule-workweek', '设置每周工作日', '蓝色为工作日，白色为休息日。点击星期切换，按本单位的每周安排设置。'),
    step('.rule-calendar-details', '设置节假日及工作、休息日期', '展开“调整具体日期”，点击日期切换工作或休息。具体日期设置优先于每周安排；系统不会自动替您确定法定节假日。'),
    step('.rule-advanced:first-of-type', '检查取卡窗口', '展开“取卡设置”，确认允许取卡的时间范围。上班取窗口内最早卡，下班取最晚卡；四次打卡还需检查中午窗口与最小间隔。'),
    step('.rule-advanced:last-of-type', '检查迟到与早退规则', '迟到先扣除重叠的已准假时长，再按此处设置的宽限和计时方式计算。缺卡不会自动补造工时，也不会直接认定旷工。'),
    step('.rule-summary-column', '核对摘要后开始计算', '核对每天工时、本月工作与休息天数、计划应出勤。确认无误后点击“确认规则，开始核对”；指引不会代您提交。', true),
  ],
  review: [
    step('.review-metrics', '先查看待核对情况', '查看员工人数、待核对人日和休息日有卡。休息日出现打卡需要人工确认当天安排，不能直接当成正常出勤。'),
    step('.review-summary-actions', '逐项或批量核对', '点击“开始核对”进入第一项待核对记录；记录较多时可用“批量处理”导出模板、填写后导入。没有待核对项时，开始核对按钮不可用。'),
    step('.review-table-toolbar', '定位员工与问题', '用姓名、工号、部门或状态筛选。筛选只影响当前查看范围，导出仍包含本月全部员工。'),
    step('.attendance-table-card .attendance-tabs', '查看三张报表', '月度考勤明细查看每日状态，天数统计查看半天制分类，工时表查看真实计时时长。点击日期或“查看员工逐日明细”可核对原始依据。'),
    step('.review-legend-line', '识别状态和待核对标记', '按底部图例阅读状态；需要自定义符号时打开“符号设置”。修改符号只改变显示，不改变计算。'),
    step('.attendance-report-actions .review-export-actions', '复核后预览与导出', '核对完成后点击“预览报表”。仍有待核对事项也可导出核对稿，文件会保留标记，不会自动补满工时。', true),
  ],
  days: [
    step('.days-summary-scroll', '查看天数统计', '应出勤天数按当天生效的排班核算。休息天数包含日历休息和单位排休，每个完整的休息半天计0.5天。个人调休计入休假合计天数。'),
    step('.attendance-table-card .hours-view-options', '展开明细与计算说明', '点击“展开明细”查看各类假期等明细；“计算说明”逐项解释指标。因公外出已包含在出勤中，各类假期已包含在休假合计中，不能重复相加。'),
    step('.days-summary-scroll tfoot', '核对当前筛选合计', '底部合计包含当前筛选的全部员工，不只当前页。待确认半天与待核对天数可能涉及同一天，不能直接相加。'),
  ],
  hours: [
    step('.hours-summary-scroll', '查看员工月度工时', '查看打卡记录工时、因公外出与认可工时。保留真实打卡计时，缺卡时未确认部分不会自动补满。'),
    step('.attendance-table-card .hours-view-options', '展开工时分类', '迟到、早退、加班默认展示；点击“展开明细”查看工时组成与休假分类；“计算说明”解释当前工时计算方式。'),
    step('.hours-summary-scroll .review-view-link', '查看工时依据', '点击该员工的“查看明细”，逐日检查被采用的打卡、补充记录和各项工时。', true),
    step('.hours-summary-scroll tfoot', '核对月度合计', '合计包含当前筛选的全部员工，含分页外记录。汇总未完整表示仍有待核对事项；请先核实原记录。'),
  ],
  detail: [
    step('.hours-drawer-header', '确认员工和月份', '先确认当前员工、工号与考勤月份，避免调整到其他员工。关闭详情可回到月度报表。'),
    step('.hours-daily-table', '选择要核对的日期', '点击左侧日期，右侧会显示当天的原始打卡、取卡结果与核对问题。请逐日查看，不用月度合计代替当天依据。'),
    step('.review-original-punches', '核对原始打卡', '对照原表检查打卡时间。未被采用不等于记录被删除，可展开“查看原因”确认是否落在取卡窗口之外。'),
    step('.review-day-actions', '补充事实或修正原表', '漏打卡、休假、因公外出或补登公司排休，点击“补充记录”；原始数据本身错误时再使用“修正源数据”。', true),
    step('.hours-source-details', '查看完整来源', '展开可查看当前日期的完整明细与来源。补充并保存后，再检查当天结果和剩余待核对事项。'),
  ],
  record: [
    step('.records-panel > p', '确认本次调整对象', '再次核对工号和日期。本次记录只作用于当前员工、当前日期，不会修改所有人的工作日历。'),
    step('.records-panel select', '选择实际情况', '个人事务或已批准但未细分假别的休假选“事假”。公司安排休息选“排休”，使用个人调休额度选“调休”。排休日实际工作，核实后选“确认出勤”。'),
    step('.records-panel .configuration-row', '填写实际时间', '补卡只填写一个打卡时间；其他类型填写开始和结束时间。原工作时段临时排休，填写班次内公司安排休息的范围。'),
    step('.records-panel textarea', '填写核实依据', '写明调整原因或依据。选择休假、因公外出或排休时，同时确认该员工在填写时段内的安排；原始打卡仍会保留。'),
    step('.records-panel form .button-row', '先预览，再确认保存', '先点击“预览调整”，检查员工、日期、类型、时间及预计变化；确认无误后，再点击“确认保存并更新考勤”。等待保存成功后检查新结果。', true),
  ],
  bulk: [
    step('.bulk-toolbar .button-row', '导出异常与补充模板', '先点击“导出异常与补充模板”。模板包含当天问题、原始打卡和独立示范表，请在填写表中按员工与日期登记。'),
    step('.bulk-toolbar', '填写类型、时间和原因', '从下拉列表选择类型。各类记录统一填写开始、结束时间；补卡填写同一时点。排休填写班次内公司安排休息的时段。不要把示范行当作实际记录导入。'),
    step('.bulk-toolbar .button-row', '导入填写后的模板', '保存填写好的 Excel，再点击“导入批量补充”。导入只先校验和预览，尚未保存进考勤。', true),
  ],
  bulkPreview: [
    step('.bulk-counts', '查看校验结果', '分别检查通过、重复、错误与空白跳过数量。重复项不会重复新增；存在错误时默认整批不保存。'),
    step('.bulk-review .table-scroll', '逐行核对预计变化', '核对工号、日期、当天问题、类型、时间、原因和预计变化。错误可下载修正模板，修改后重新导入。'),
    step('.bulk-review > .button-row', '确认后批量保存', '核实无误再点击“确认批量保存并更新考勤”。有错误时，只有明确选择“仅保存通过项”才保存通过记录；数据或规则变化后需要重新校验。', true),
  ],
  export: [
    step('.export-preview .attendance-tabs', '检查三张报表', '依次查看考勤明细、天数统计和工时表。下载的工作簿还包含单独的使用说明表，导出范围为本月全部员工。'),
    step('.export-check-summary', '核对导出范围与状态', '确认月份、员工数及待核对人日。有待核对项时导出核对稿；需要继续处理可点“返回核对”。'),
    step('.export-settings input', '设置文件名称', '填写便于识别的名称。存在待核对事项时，实际下载名称会保留“核对稿”标识。'),
    step('.export-settings > button', '下载并复核', '点击“下载 XLSX”，等待生成后在浏览器下载列表打开。建议用 Excel 或 WPS 复核使用说明、考勤明细、工时表和天数统计。', true),
  ],
} satisfies Record<string, TourStep[]>
export type TourPage = keyof typeof attendanceTours
export const tourStorageKey = 'jx:attendance-tour:v1'
export type TourMemory = { version: 1; legacy: boolean; seen: TourPage[] }
/** 读取并兼容已有的引导完成记录。 */
export function readTourMemory(raw: string | null, legacySeen: boolean): TourMemory {
  try {
    const parsed = JSON.parse(raw ?? 'null') as TourMemory | null
    if (parsed?.version === 1 && typeof parsed.legacy === 'boolean' && Array.isArray(parsed.seen))
      return { version: 1, legacy: parsed.legacy, seen: parsed.seen.filter(/* 保留当前版本可识别的引导阶段，兼容旧阅读记录。 */ p => Object.hasOwn(attendanceTours, p)) }
  } catch { /* Invalid preference must never block attendance. */ }
  return { version: 1, legacy: legacySeen, seen: [] }
}
