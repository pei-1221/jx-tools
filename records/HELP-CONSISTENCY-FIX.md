# 类型说明与应出勤一致性修复

基线：981f418b87b418a62996fce727b3065ccec84576。用户授权修正并在验证后合入 main。新手指引改造暂停。

核对结论：工时计算说明、report-metrics 和导出均采用规则工作日数乘每日工作时长（按规则扣午休、具体日期优先）。个人休假、确认休息及休息日出勤不改变应出勤。一级合计由认可、休假、安排休息、登记旷工、未确认构成；说明保留净差额及具体原因，包括净额抵消的不同来源。此口径与用户要求一致，不修改计算函数或实际考勤结果。

修复：HoursDrawer 顶部改为读取同员工工时表应出勤值；原值累计个人安排造成 168h 在详情中成为160/176h。RecordTypeHelp 隔离 portal 的 close/cancel/click/pointerdown 事件，关闭后焦点回到说明按钮，避免父级逐日明细一同关闭。计算说明补足固定口径的边界。

验证：先新增 browser-help-consistency.mjs，在原版离线 HTML 上复现失败；修复后完整 npm run ci 通过（218 项测试、类型、lint、构建），离线构建通过。Edge 157.0.4341.46、Chrome 157.0.8103.79 各52项浏览器断言通过：三种退出方式、草稿与已保存项目保留、焦点及父级Esc、两次/四次打卡、正常/休息/休息日出勤/差额相抵、320/390/540/1440宽度、无业务网络请求或浏览器异常。

脚本位于 code/source/scripts/browser-help-consistency.mjs；证据本地保存在 evidence-help。运行前执行 npm run build 和 node scripts/build-offline.mjs，再运行 node scripts/browser-help-consistency.mjs，可加 --chrome。--baseline 需要保留基线 HTML，仅用于复现旧问题，预期失败。

范围限制：本次使用现有本地依赖，未全新安装；未重新进行 Excel/WPS、满容量或全部模块全流程验收。已知构建体积和依赖指令警告仍如实保留。未公开部署。
