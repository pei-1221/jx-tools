# 考勤帮助真实截图场景索引

采集日期：2026-11-17；界面基线：`7b71048bc58b15380d0b3e14861680c718147a9c`。同一工作树内仅帮助内容的配图关联和内联加载有改动，考勤业务界面及计算代码未变；不是宣称来自最终提交的干净构建。

Windows 本机 Microsoft Edge 157.0.4341.60，1440×1000 CSS 像素，DPR 1、100% 页面缩放。虚构员工 `001 / 示例甲 / 演示部门`，2026-11。红框取真实 DOM 边界并向外留 4px，不覆盖文字；无重绘或生成图。PNG 与 SHA-256/时间/选择器详见 [manifest](../../code/source/src/attendance/help-shots/manifest.json)。

8 阶段、29 问题、92 步骤引用 47 张图片。图片为操作位置说明，不代表截图中的示例业务结果适合套用到其他日期。类型不同的时间表单单独配图。

|场景|操作步骤|真实截图|
|---|---|---|
|entry|import 第1步「选择文件」；formats 第1步「区分原始表和备份」；import-errors 第1步「检查原文件」；import-errors 第3步「重新导入并复核」|[查看](../../code/source/src/attendance/help-shots/entry.png)|
|sheet|import 第2步「选择工作表」；formats 第2步「核对结构」|[查看](../../code/source/src/attendance/help-shots/sheet.png)|
|month|import 第3步「确认年月」；mapping 第2步「检查日期来源」|[查看](../../code/source/src/attendance/help-shots/month.png)|
|import-preview|import 第4步「检查识别结果」；mapping 第3步「对照原表」；import-errors 第2步「定位读取问题」|[查看](../../code/source/src/attendance/help-shots/import-preview.png)|
|import-next|import 第5步「进入规则设置」|[查看](../../code/source/src/attendance/help-shots/import-next.png)|
|mapping|mapping 第1步「选择结构与列」|[查看](../../code/source/src/attendance/help-shots/mapping.png)|
|rules-mode|rules 第1步「选择打卡方式」|[查看](../../code/source/src/attendance/help-shots/rules-mode.png)|
|rules-shifts|rules 第2步「填写规定班次」；lunch 第2步「区分规则与登记」|[查看](../../code/source/src/attendance/help-shots/rules-shifts.png)|
|rules-summary|rules 第3步「检查摘要」；calendar 第3步「核对影响范围」|[查看](../../code/source/src/attendance/help-shots/rules-summary.png)|
|rules-lunch|lunch 第1步「设置午休」|[查看](../../code/source/src/attendance/help-shots/rules-lunch.png)|
|records-time|lunch 第3步「按真实时段填写」；half-day 第1步「登记公司排休时段」；rest 第1步「按休息原因选类型」；rest 第2步「核对排班，再填时段」|[查看](../../code/source/src/attendance/help-shots/records-time.png)|
|rules-week|calendar 第1步「选择每周工作日」|[查看](../../code/source/src/attendance/help-shots/rules-week.png)|
|rules-calendar|calendar 第2步「调整具体日期」|[查看](../../code/source/src/attendance/help-shots/rules-calendar.png)|
|rules-window|windows 第1步「展开取卡设置」|[查看](../../code/source/src/attendance/help-shots/rules-window.png)|
|rules-tolerance|windows 第2步「检查宽限」；overtime 第1步「核对迟到早退」|[查看](../../code/source/src/attendance/help-shots/rules-tolerance.png)|
|unused|windows 第3步「查看具体未采用原因」；unused 第1步「展开原因」|[查看](../../code/source/src/attendance/help-shots/unused.png)|
|review-tabs|reports 第1步「查看月度状态」|[查看](../../code/source/src/attendance/help-shots/review-tabs.png)|
|days|reports 第2步「查看天数」；days 第3步「核对两类待处理值」；leave 第3步「核对明细与合计」|[查看](../../code/source/src/attendance/help-shots/days.png)|
|hours|reports 第3步「查看工时」；rest 第3步「查看归类」；business 第3步「检查认可工时」；overtime 第3步「避免重复加总」；hours 第1步「查看说明」|[查看](../../code/source/src/attendance/help-shots/hours.png)|
|days-help|days 第1步「查看计算说明」；days 第2步「理解半天」|[查看](../../code/source/src/attendance/help-shots/days-help.png)|
|review-filter|filter 第1步「筛选员工」|[查看](../../code/source/src/attendance/help-shots/review-filter.png)|
|hours-options|filter 第2步「展开明细」；hours 第2步「展开组成」|[查看](../../code/source/src/attendance/help-shots/hours-options.png)|
|legend|filter 第3步「调整显示符号」|[查看](../../code/source/src/attendance/help-shots/legend.png)|
|detail-date|missing 第1步「定位员工日期」；rest-work 第1步「核实日期与打卡」；records 第1步「确认对象」|[查看](../../code/source/src/attendance/help-shots/detail-date.png)|
|records-type|missing 第2步「按事实处理」；records 第2步「选类型与时间」；punch 第1步「已有真实卡」|[查看](../../code/source/src/attendance/help-shots/records-type.png)|
|detail-result|missing 第3步「复查结果」；half-day 第3步「检查天数与工时」；punch 第3步「复核取卡」；hours 第4步「保留真实计时」|[查看](../../code/source/src/attendance/help-shots/detail-result.png)|
|detail-nodes|unused 第2步「对照实际规则」；unused 第3步「选择处理方式」；select-punch 第1步「打开节点修改」|[查看](../../code/source/src/attendance/help-shots/detail-nodes.png)|
|select-punch|select-punch 第2步「选择真实记录」；select-punch 第3步「保存并复核」；half-day 第2步「核对上午真实下班卡」|[查看](../../code/source/src/attendance/help-shots/select-punch.png)|
|attendance-confirmation|rest-work 第2步「登记确认出勤」；rest-work 第3步「预览保存再核对」|[查看](../../code/source/src/attendance/help-shots/attendance-confirmation.png)|
|records-preview|records 第3步「预览调整」|[查看](../../code/source/src/attendance/help-shots/records-preview.png)|
|records-save|records 第4步「确认保存」|[查看](../../code/source/src/attendance/help-shots/records-save.png)|
|punch-time|punch 第2步「确实漏卡」|[查看](../../code/source/src/attendance/help-shots/punch-time.png)|
|leave-record|leave 第1步「选择实际假别」；leave 第2步「填批准时段」|[查看](../../code/source/src/attendance/help-shots/leave-record.png)|
|business-record|business 第1步「区分原因」；business 第2步「填写时段」|[查看](../../code/source/src/attendance/help-shots/business-record.png)|
|absence-record|absence 第1步「先核实事实」；absence 第2步「填写范围和依据」|[查看](../../code/source/src/attendance/help-shots/absence-record.png)|
|overtime-record|overtime 第2步「登记有据加班」|[查看](../../code/source/src/attendance/help-shots/overtime-record.png)|
|bulk-toolbar|bulk 第1步「下载模板」；bulk 第2步「填写身份与日期」；bulk 第3步「填写起止时间」；bulk 第4步「导入预览」|[查看](../../code/source/src/attendance/help-shots/bulk-toolbar.png)|
|bulk-preview|bulk-errors 第1步「看数量和行号」；bulk-errors 第2步「修改错误」|[查看](../../code/source/src/attendance/help-shots/bulk-preview.png)|
|bulk-save|bulk-errors 第3步「明确保存范围」；bulk-errors 第4步「保存后复核」|[查看](../../code/source/src/attendance/help-shots/bulk-save.png)|
|hours-help|hours 第3步「核对月度差额」|[查看](../../code/source/src/attendance/help-shots/hours-help.png)|
|export-open|export 第1步「打开预览」|[查看](../../code/source/src/attendance/help-shots/export-open.png)|
|export-summary|export 第2步「确认范围与状态」|[查看](../../code/source/src/attendance/help-shots/export-summary.png)|
|export-download|export 第3步「下载文件」|[查看](../../code/source/src/attendance/help-shots/export-download.png)|
|export-tabs|export 第4步「在Excel或WPS复核」|[查看](../../code/source/src/attendance/help-shots/export-tabs.png)|
|file-strip|backup 第1步「先检查保存状态」|[查看](../../code/source/src/attendance/help-shots/file-strip.png)|
|backup|backup 第2步「导出项目备份」；restore 第3步「保留可恢复副本」|[查看](../../code/source/src/attendance/help-shots/backup.png)|
|restore|backup 第3步「在新设备恢复」；restore 第1步「区分文件用途」；restore 第2步「按提示排查」|[查看](../../code/source/src/attendance/help-shots/restore.png)|

## 复用边界

- 通用的类型选择、报表入口和保存按钮可复用；补卡单时点与其他类型的起止范围不可混用。
- `select-punch` 为11月3日下班节点选择11:00的预览；没有把预览截图当作已保存证据。
- `records-time` 为补充登记排休时段；请假示例使用事假，并不代表所有假别均已逐项保存验收。
- Excel/WPS 内填表和复开属于外部软件操作，正文保留说明；配图展示网页相关入口，不冒充办公软件截图。
- 备份恢复图展示确认恢复前的真实预览；脚本另外实际下载、读取并确认恢复。
