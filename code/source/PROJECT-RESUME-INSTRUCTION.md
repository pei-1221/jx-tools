# 继续 V41

GitHub 源码仓库接续请先读根目录 README.md 和 HANDOFF.md。以下“完整包”路径指本地发布归档；当前仓库不包含历史包、打包校验脚本和 evidence 日志。

本轮已按用户确认的 V41 安全修复方案实施。先读完整包根目录 `00-START-HERE.md`、`records/V41-VALIDATION.md` 和源码 `docs/security-v41.md`。

运行完整包 `node checks/verify-package.mjs` 核对归档；在源码目录使用 Node 24 执行 `npm ci`、`npm run ci`。运行 `node scripts/build-offline.mjs` 重建单文件离线 HTML。旧版完整包位于历史目录，保留原始 Git bundle。

V4 核对记录属于项目快照；禁止重新引入独立持久化作为权威数据源。导入、项目包和导出应走 Worker；ZIP 实际解压校验、CSV 公式型文本拦截、资源预算和修订冲突检查必须保留。

后续修改继续区分自动验证、实机样例验证及公开发布。当前线上服务未修改。源数据与个人项目备份仅留在本设备。

数据清洗工作台每次修改并验证后，将源码和对应的回归测试同步到 GitHub 仓库 pei-1221/jx-tools 的工作分支，并核对远端提交。离线验收包单独更新，生产发布另行确认。
