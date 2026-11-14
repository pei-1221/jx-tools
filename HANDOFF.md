# Work / Codex 代码交接

## 当前基线

2026-11-14运营后台增量基于main `95c32e3`：新增模块授权统计、异常跟踪、公告与开关、共享会话和CloudBase适配。验收及未上线事项见 [运营验证记录](records/OPERATIONS-VALIDATION-2026-11-14.md) 和 [部署说明](code/source/docs/architecture/operations-launch.md)。本机验收与真实云验收分开记录；域名、云身份、备份恢复及仓库授权未完成前不得宣称已上线。指引弹窗方案继续暂停。

后台第一版基于 main `2fc0eff` 增量开发，同一应用的 `/#/admin` 与 `/#/support`，验证见 [后台验收记录](records/ADMIN-V1-VALIDATION.md)，维护说明见 [架构与运维](code/source/docs/architecture/admin-v1.md)。只接收用户明确提交的反馈/报表，不自动上传已有本地项目。运行数据和随机密码在忽略的 user-data 目录，不得提交；未公开部署。

V41 源码版本 0.41.0；V40 基线提交标识及先前验证结果见 records/V41-VALIDATION.md。该报告记录的是本地 V41 验证，不能把它当成后续提交已经通过的证据。本仓库以 V41 源码快照开始，不导入旧 Git 历史。

## 当天选卡整合验收

`work/attendance-daily-punch-reviewed-2026-11-13` 整合 `3448766` 当天选卡与 `e32289d` 界面修复，并修复旧项目计算版本迁移遗漏。199 项测试及桌面、弹窗窄屏、保存失败保护和静态/离线浏览器回归通过。具体证据、边界和复测方式见 [整合验收记录](records/DAILY-PUNCH-REVIEW-2026-11-13.md)。用户已授权验收通过后合并 main；未授权公开部署。下方独立分支记录是整合前的交接历史。

## 导入界面修复的独立分支

`work/import-status-fix-2026-11-13` 基于 `8c78213`，包含步骤悬停修复、统一文件处理状态和首次导入底部高度修复，详见 [修复与验证记录](records/IMPORT-UI-FIX-2026-11-13.md)。用户的另一项考勤开发尚在进行，本分支不覆盖该任务；接续时核对考勤任务最终提交，再比较/合并本修复。不能把本分支视为已经包含正在开发的考勤改动。

## 每次接续

基于 981f418 完成类型说明关闭隔离及应出勤显示一致性修复，口径核对与验证见 [修复记录](records/HELP-CONSISTENCY-FIX.md)。新增浏览器回归需随改动保留；新手指引弹窗改造暂停。

1. 获取远端最新版本，检查工作区及当前提交。遇到未提交修改先保留，不使用强制重置或强制推送覆盖。
2. 从确认的基线创建任务分支，命名为 work/任务名 或 codex/任务名。两个聊天不要同时改同一分支。
3. 修改前阅读相关模块及测试，保持原有业务口径。必要时先添加缺陷回归测试。
4. 在 code/source 下运行 npm run ci；涉及导入、备份或离线打包时补相应验证。浏览器脚本当前依赖 Windows Edge/Chrome，云端若不可用须明确列出未验证项。
5. 提交到任务分支。交接时说明分支、提交 SHA、改动目的、测试结果和未验证项；不能仅用“最新版”标识交接内容。
6. 下一个执行方获取该提交并复核。合并主分支与公开部署须符合用户授权，不自动修改仓库可见性、协作者或发布业务数据。

## 必须保留

- CSV 风险字符串拒绝并提供 XLSX 路径，禁止偷偷修改用户原文。
- 每表 100,000 数据行、256 列、每文件 13 表，其他预算以 resource-limits.ts 为准；独立上限，不截断数据。
- 内联 Worker、超时/取消、ZIP 实际解压预算、V4 核对记录原子保存与修订冲突保护。
- 业务数据本地处理；仅提交源码、文档和确认的合成样例。不得提交凭据、真实表格、项目备份、运行缓存或含敏感内容的日志。

## 自动化边界

GitHub 是版本交接点。当前未配置定时轮询、自动合并、聊天自动触发或部署。首次上传和每次提交必须如实说明已完成的动作；仓库写入权限本身不等于某个聊天具备全部 Git 工具。

## 考勤增量分支

`work/attendance-time-template-days` 的规则、实现、测试与待验收项目见 [records/ATTENDANCE-TIME-DAYS.md](records/ATTENDANCE-TIME-DAYS.md)。这是相对于 V41 的分支改动；浏览器与 Excel/WPS 交互仍待验收。接续时先核对远端该分支的具体提交。

## 用户指定基线的午休独立增量

`work/attendance-lunch-only` 从 5de7c26 直接分出，仅增加“工时不计午休”及相关联动，不包含 e783cab 的其他改动。修改范围与179项检查结果见 [records/ATTENDANCE-LUNCH-ONLY.md](records/ATTENDANCE-LUNCH-ONLY.md)。后续以该分支的明确提交接续。

## 工作日历应出勤与导出美化

`work/attendance-export-calendar` 从已确认的 bfba267 午休独立版继续，只修正应出勤天数并美化导出。186项测试、类型检查和构建通过；浏览器及Excel/WPS实机仍待验收。范围和验证见 [records/ATTENDANCE-EXPORT-CALENDAR.md](records/ATTENDANCE-EXPORT-CALENDAR.md)。接续时核对具体提交，main与网站未改。

## 天数统计计算说明

`work/attendance-days-help` 从 714bf03 继续，只增加“展开分类”右侧的“计算说明”按钮和只读弹窗。186项测试、类型检查和构建通过，浏览器交互待验收。范围与验收见 [records/ATTENDANCE-DAYS-HELP.md](records/ATTENDANCE-DAYS-HELP.md)。
