# 后台导航修复

用户发现：左侧鼠标悬停出现深蓝底；操作日志切到账号与权限白屏。

原因：全局button:hover:not(:disabled)覆盖侧栏默认背景；六页共用rows，切换page会先渲染一次旧rows，再执行useEffect清空。账号页对日志记录不存在的modules调用map，导致渲染异常。

修复：rows与所属page一起存储，渲染时只取当前page的数据，旧页面或迟到响应不能作为当前表格的行。原有请求代次判断保留。侧栏独立覆盖hover浅灰蓝，选中保持浅蓝，键盘焦点保留可见边框。不修改服务端权限、计算或其他界面。

验证：npm run ci通过（225项、Lint、类型检查、构建）；git diff --check通过。新增scripts/browser-admin-navigation.mjs：重复日志→账号、迟到响应隔离、悬停色、pageerror检查；脚本Lint通过。本环境Chromium仍因SIGABRT无法启动，未宣称该浏览器脚本已通过。Windows实机待用户复验。
