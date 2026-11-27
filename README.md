# JX TOOLS

V41 源码交接仓库。源码版本 0.41.0，项目备份格式 jx-project-v4。

## 开发与验证

使用 Node.js 24，在仓库根目录执行：

```sh
cd code/source
npm ci
npm run ci
node scripts/build-offline.mjs
```

Windows PowerShell 如限制 npm.ps1，使用 npm.cmd。静态构建位于 code/source/dist，单文件离线版生成在仓库根目录 jx-v41-offline.html。开发服务使用 npm run dev。

## 交接

从[当前生产交接](HANDOFF.md)查看正式版本、回退点和账号开发进度。V41 的历史安全基线见 code/source/docs/security-v41.md 和 records/V41-VALIDATION.md。

本仓库保留源码、锁文件、测试、固定合成样例，以及已筛选的帮助截图和验收证据。完整发布包、V40 历史、依赖目录与真实用户数据不进入仓库。旧验证报告中的部分 evidence 路径仍指向本地完整交接包；以仓库实际文件为准。

这是代码交接仓库，不会自动发布网站，也不会因为连接了 GitHub 而自动启动两个聊天轮流工作。

## 历史集成版本（2026-11-19）

PR #9 整合统一后台（#6）、考勤图文帮助（#7）和帮助内容编辑器（#8），保留既有考勤计算。2026-11-16 的后台移除记录是历史状态，不是本次代码状态。

考勤等本地处理功能仍可使用静态站点或单文件离线版；在线反馈、使用统计、后台及帮助发布分别需要配置对应服务。未配置时不能认定这些在线服务可用。单文件离线版由当前源码构建，不随云端帮助发布自动更新。

代码合并不等于正式上线。当前后台云预览仅为待初始化模式，独立身份、真实数据库、备份恢复、监控、邮件和正式 HTTPS 域名仍有上线门槛。见 [合并检查及三类清单](records/MERGE-READINESS-2026-11-19.md)、[部署门槛](code/source/docs/cloudbase-admin.md)。不直接部署历史离线文件或旧后台包。
