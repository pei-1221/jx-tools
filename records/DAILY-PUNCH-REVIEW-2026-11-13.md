# 当天选卡与界面修复整合验收

## 输入与结论

- 当天选卡：`work/attendance-daily-punch`，`344876691ad7af07868fa6d5cfe38450c156aa13`。
- 界面修复：`work/import-status-fix-2026-11-13`，`e32289da1fd18fef73a94c34917fdbb1023cd950`。
- 共同基线：`8c78213cdaefadcf5d9f496f03fadb82df6d7873`。
- 整合分支：`work/attendance-daily-punch-reviewed-2026-11-13`。

用户授权检查通过后合并。精确下载并校验当天选卡分支 247 个文件的 Git blob SHA；原分支 198 项测试通过。与已验证的界面修复无源码文件冲突，保留双方改动。验收发现一项需修复的问题，已补回归测试并修正；最终 199 项测试和浏览器验收通过，可合并 main。未公开部署。

## 发现并修复

当天选卡分支新增批准部分休息的天数规则，却继续使用 `attendance-v8-confirmed-half-days`。恢复旧版已计算项目时，升级函数直接返回旧快照，已保存报表不会按新口径重新生成，而界面会按当前计算函数展示结果。

将计算标识更新为 `attendance-v9-daily-punch`，沿用既有原子保存和历史结果保留机制；恢复提示改为通用的“考勤计算口径已更新，历史结果保留，请复核。”新增测试先确认原实现失败，再验证新版本触发重算、源字节和历史保留、输入项目不被修改、重复打开不重复迁移。

## 实测结果

- `npm run ci`：代码规范、源码/测试类型检查、199/199 项测试、生产构建通过。保留原有 React Router 构建提示，未提高警告阈值。
- 新增 `scripts/browser-daily-punch.mjs`：两次/四次打卡均实测。真实选择 11:00 下班、已批准 11:00—18:00 休息时，出勤 0.5 天、休息 0.5 天、认可 2 小时；原始字节、其他员工/日期及全月规则不变。
- 弹窗空依据拦截、Escape 只关闭内层、取消无写入、保存后刷新保留、恢复自动并留痕通过；1440px 桌面与 540/390px 弹窗不溢出。
- 模拟 IndexedDB 配额/事务错误，原项目未覆盖，弹窗及草稿保留。最初测试使用精确标签读取非空 textarea 导致误报，截图与修正后的断言确认并非草稿丢失。
- `browser-attendance-tour.mjs`：首次指引、跳过/重放、实际考勤阶段、弹窗 Escape 隔离和老用户偏好通过。
- `browser-import-feedback.mjs`、`browser-task-feedback.mjs`：四模块导入卡片保持原高度，状态/取消按钮不形成整行蓝条；批量模板导入导出、普通备份恢复、核对页取消通过。
- `browser-security.mjs`：Edge 离线和 Chrome 静态 CSP 下，CSV 风险阻断、XLSX 字符串保真、核对备份、清空存储后普通/加密恢复、错密拒绝、5 种宽度与取消保护通过。未观察到业务数据外传或页面脚本错误。

## 复测

在 `code/source` 执行 `npm ci`、`npm run ci`、`node scripts/build-offline.mjs`。安装 Playwright Chromium 或通过 `JX_BROWSER` 指定可用浏览器后，运行上述浏览器脚本。`browser-security.mjs` 沿用 Windows Edge/Chrome 路径。生成证据位于根 `evidence/`，不纳入源码提交。

本次沿用已锁定且已安装依赖完成验证；未重新执行联网依赖安装、Excel/WPS 复开、全部容量边界性能或真实业务表逐项核算。窄屏检查针对弹窗尺寸，考勤完整工作台仍要求电脑端。仓库没有 GitHub Actions，本地检查通过不代表远端 Actions 运行。离线 HTML 可由构建脚本生成，本地另保留验收截图和校验清单。
