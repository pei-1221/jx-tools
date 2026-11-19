# 上线检查 2 · 后端入口与云网关

核对日期为 2026-11-19。源码基线为 2f99c1f，结果对应此次修复候选。已检查统一后台 Dockerfile、打包白名单、服务端注册与网页调用方、帮助云函数构建及本地测试服务。用户已提供静态部署包。线上公开帮助 GET 返回 200，含 29 篇正文、7 个引用图片 ID 和 7 个图片链接。该包不含服务端路由映射；全部云端 HTTP 路径、绑定目标和已部署云函数修订仍需与控制台核对。以下注册表描述候选代码的能力。

## 统一后台运行方式

- 云容器由 `server/entry.ts` 分派。显式启用待初始化模式时，仅精确的 `GET /api/health` 返回 200、`ready:false`，其余请求均返回 503。常规模式在初始化、数据库和密钥有效后启动业务服务。
- 正常运行且设置静态根目录时，`GET/HEAD /`、`/index.html` 和构建清单中命中的 `/assets/…` 提供静态文件。管理页面的井号片段由前端处理。
- 普通 API 写入检查来源及 JSON 类型。登录后写入还须携带会话和 CSRF 值。健康探测、公开操作、账号入口等分别有各自条件。下表省略重复的 `/api/` 前缀。

| 方法及路径 | 用途和访问条件 |
|---|---|
| GET health | 运行模式下探测数据库。待初始化模式使用上文的独立响应。 |
| GET public/config | 返回模块采集开关，用于客户端判断服务可用性。 |
| POST public/events、public/feedback | 接收约定结构的匿名使用事件或用户主动反馈，后端按字段校验。仅考勤模块支持事件采集。 |
| POST auth/login | 登录并创建受保护会话，凭据包含密码和验证码或恢复码。 |
| POST auth/reset-request、auth/link-info、auth/link-complete、auth/invite-enrollment | 申请重置、检查链接用途、完成验证及受邀人绑定验证器，执行来源校验和频率限制。 |
| GET auth/me、POST auth/logout | 查询或结束当前已登录会话。 |
| GET account/profile | 查询本人的安全资料和会话摘要。 |
| POST account/revoke-session、account/revoke-others、account/password、account/recovery、account/totp-start、account/totp-finish、account/email | 管理本人的会话、密码、恢复码、验证器及邮箱，按具体操作复核权限和凭据。 |
| GET admin/overview、admin/feedback、admin/errors | 按角色和可见模块返回汇总、反馈及失败记录。 |
| POST admin/feedback、admin/errors | 主管理员或获授权的操作员更新目标模块的处理状态，修订号冲突时取消写入。 |
| POST admin/improvements | 主管理员更新改善事项的处理状态。 |
| GET/POST admin/modules | 主管理员查询模块设置或更改已接入的考勤统计开关。 |
| GET/POST admin/accounts | 主管理员读取账号或更改现有账号权限及启停状态。修改时核验当前验证器，拒绝经此路径直接创建账号。 |
| POST admin/invite | 主管理员经再次验证后邀请或恢复后台账号。受邀人需完成邮箱验证与验证器绑定。 |
| GET admin/audit | 主管理员按查询期间查看审计记录。 |
| GET/POST admin/maintenance | 主管理员读取维护状态、配置告警或向自己已验证的邮箱发测试邮件。 |

### 清理与复测

旧版 `allowLegacyAccountCreation` 仅由内存服务测试启用，正式界面使用邀请流程。候选已删除该选项和直接建号分支。保留正常的账号更新与停用接口。测试核对现有账号更新、权限变更后旧会话失效、直接创建被拒绝和正常邀请流程。

本地独立测试入口包括 `scripts/dev-admin-server.mjs`（127.0.0.1:8787）、`scripts/dev-help-server.mjs`（127.0.0.1:5181）及 `local-test/start.ts`（默认 127.0.0.1:5188）。合成帮助服务的 `reset-fixture` 等操作仅在开发脚本中实现。Dockerfile 只复制依赖清单、server 和 dist，帮助函数按明确的源码清单编译。这些开发服务均未在候选后端入口注册。前端开发代理和预览工具用于本地验证。

## 帮助云函数

`jx-help-content` 的 HTTP 入口仅允许 GET，公开已发布的正文及正文引用的图片。无发布版本时返回 404，临时取图失败时返回 503，禁止的 HTTP 方法返回 405。SDK 调用从服务端运行环境读取身份，校验非匿名且 UID 命中管理员名单后，才分派 read、save、publish、rollback、history 和 upload。以上 SDK 动作有编辑器等实际调用方。

仓库中的历史记录确认 `/jx-help-preview` 承载过公开帮助读取，现网路由应保留至替代入口和配图验证完毕。`docs/attendance-help/ADMIN-EDITOR.md` 记录了当时的云配置及测试，`records/ADMIN-PREVIEW-2026-11-19.md` 记录后台待初始化预览。两份记录均须与本次实际部署比对。

## 本地证据

- `backend-tests.log` 记录 35 个后台、帮助存储及权限等既有回归用例，全部通过。
- `backend-regressions.log` 记录两个新增用例，覆盖单张图取址失败时的公开响应，以及 SQLite 主管理员离线恢复时对仅有存储键的旧凭据的清理。
- 服务器专用文件集在临时目录内单独运行验证器密钥生成命令，独立核对 Base32 与十六进制结果代表相同二十字节。验证未记录密钥。
- 服务端和帮助云函数合计 246 处有函数体的实现均有相邻中文说明，包含箭头函数及匿名回调。TypeScript AST 逐项核对。除上述明确修复和许可证文件的精确静态白名单外，候选后端改动仅增加说明。
