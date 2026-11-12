# V41 维护与部署说明

用户批准的 V41 修复方案补充容量与备份基线。业务规则、原始数据本地处理、免费功能范围及正式发布门槛沿用原有文件。

## 开发与重建

使用 Node 24 和锁文件执行 `npm ci`、`npm run ci`。CI 包含 ESLint、测试类型检查、155 项测试及生产构建。`node scripts/build-offline.mjs` 从当前 dist 重建包根目录的离线 HTML；Worker 以 `?worker&inline` 打包，不能改成依赖外部 worker 文件而不补离线测试。

`scripts/capacity.mjs` 用 `node --expose-gc` 执行；浏览器脚本使用本机 Edge/Chrome 的临时配置。`checks/offline-regression.cjs` 位于完整包根目录，保留四模块历史回归；Office 兼容检查仅打开生成的测试文件。测试脚本涉及的样例均为合成数据。

## 静态托管

仅发布 `code/deploy` 内容。通过 HTTPS 提供；JS 用 application/javascript、CSS 用 text/css；不上传源码、历史包、用户文件或测试证据。候选响应头如下，正式启用前先在隔离位置验收：

```
Content-Security-Policy: default-src 'none'; script-src 'self' blob:; worker-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

该模板用于外部 JS/CSS 的静态站点，不适用于直接套在离线单文件 HTML 上；离线文件使用内联模块/data URL。HSTS 需在正式域名和所有子域 HTTPS 部署核验后单独决定。正式部署未执行。

## 数据格式

V4 在项目快照中增加 `cleaningReviews: Array<{ sourceVersionId: string; entries: Array<[key: string, batch: string | null]> }>`。来源必须是已有 source 数据版本，来源和记录键不得重复。普通/加密包的内部内容一致；AES-GCM 使用随机 16 字节盐、12 字节 IV，PBKDF2-SHA256 为 600,000 次。

本地迁移读取旧 `jx-cleaning-reviews` 数据库后，和整个 V4 项目一次提交。导入旧备份不读取旧核对数据库；旧包缺失的记录无法恢复。项目修订冲突要求用户恢复最新项目再操作。所有验证在持久化前完成，事务失败不清理旧项目。

资源限制集中在 `resource-limits.ts`。项目包预算为导入检查，避免阻止已保存旧项目尝试导出。容量边界、第三方安全公告、浏览器及 Excel/WPS 兼容性应在后续版本持续复核。
