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

先读 HANDOFF.md、code/source/docs/security-v41.md 和 records/V41-VALIDATION.md。

本仓库保留源码、锁文件、测试及固定合成样例。完整发布包、V40 历史、截图、验证日志、依赖目录与真实用户数据保留在本地，不进入仓库。验证报告中的 evidence 路径及历史文档中的截图链接指向本地完整交接包，当前源码仓库不包含这些文件。

这是代码交接仓库，不会自动发布网站，也不会因为连接了 GitHub 而自动启动两个聊天轮流工作。
