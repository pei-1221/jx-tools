# 独立后台预览配置进度

2026-11-19（北京时间）。延续用户对独立预览的授权，不购买、不升级、不开启按量付费、不修改正式网站或帮助 CMS。

- 用户将腾讯云标签页分离为独立 Edge 窗口后，电脑工具恢复可读。
- 已在 jianxu-tools 文档数据库实例 tnt-1rarbiiqk 创建 `jx_admin_preview_records`；创建时选择“无权限[ADMINONLY]”，随后权限页面确认选中。集合为空。截图：`evidence-release-20261118/admin-preview-private-collection.png`。
- 现有 `jx_help_cms` 未修改。
- 云托管 `jx-admin-preview` 已创建，部署 001（控制台时间 2026-11-19 09:44:07，任务 2681890）状态正常，1 实例、100% 流量，1 CPU / 2 GiB，持续运行，服务端口 8787。没有购买、升级或开启按量付费。持续运行会消耗现有额度。
- 上传来源为干净提交 `7183ff5f4895d331804805ae6a8160bedc708739` 的白名单包，ZIP SHA-256：`f67973f2d4aa7f2e65209870c60ed615f47c4f18af8166d172d3bfa472132aa1`。Node.js 24.22.2 容器实际构建、推送和启动成功；镜像摘要 `sha256:0582ba45b6984064ad99327525c164e9e8527251d31558ae1fcec06892ddba79`。
- 默认 HTTPS 地址：`https://jx-admin-preview-336789-13-1319108781.sh.run.tcloudbase.com`。没有配置自定义域名。控制台明确提示默认域名只用于开发测试，不能据此认定正式域名已准备好。
- 为首次取得默认 HTTPS 域名而增加显式待初始化模式 `JX_PROVISIONING=1`。该模式不导入数据库、账号、网页、后台定时任务；仅 GET /api/health 返回存活结果并标记 ready:false，所有业务路径返回 503。正常配置错误不会自动进入此模式。
- 完整 CI 通过（259 项测试、lint、类型检查、构建、帮助云函数验证）。新增测试验证待初始化模式拒绝首页、登录、后台数据、反馈写入和就绪探测。

## 真实浏览器验证（11 月 19 日约 10:40–10:45）

- 本机 Edge 直接访问 HTTPS `/api/health`，实际正文为 `{"ok":true,"ready":false,"mode":"provisioning"}`。
- 同一浏览器访问首页，实际正文为 `{"error":"后台预览尚未初始化","ready":false}`。这是业务尚未开放的预期保护；浏览器正文观察不代替 HTTP 状态码专项验证。
- 内置浏览器此前仅取得“风险提醒”标题，未取得正文；本次 Edge 正常取得应用响应，没有绕过浏览器安全警告。不推断先前提醒的原因。
- 证据：`evidence-release-20261118/admin-preview-service.png`、`evidence-release-20261118/admin-preview-health.png`。
- GitHub Quality #31（提交 7183ff5）成功：<https://github.com/pei-1221/jx-tools/actions/runs/44437737075>。

## 初始化阻塞与后续顺序

目前仅设置 `JX_PROVISIONING=1`，API Key 注入仍未启用，未初始化管理员，未向数据库写入后台记录。在线开发入口可打开候选文件，但不证明在线开发环境和运行容器共享身份或环境变量。

本次点击更新表单的 API Key 注入开关被自动审批拒绝：审批器认为会扩大预览服务访问云资源的权限，且现有授权不覆盖该操作。未绕过拒绝，也未提交更新部署。需要补充确认后才继续该访问配置；不能复用范围不明的帮助 CMS 身份或默认把环境级管理员权限当成集合级隔离。

### 补充核查：API Key 无法满足已批准的集合隔离

用户随后明确同意“核对并配置最小权限的专用身份”，且约定如只能授予整个环境则停下说明。再次尝试展开 API Key 注入开关仍被自动审批拒绝，理由为尚未确认集合级限制；没有启用或提交配置。

查阅腾讯云官方资料后确认，这条 API Key 路径不能直接当作集合级最小权限方案：

- [CreateApiKey 官方接口说明](https://cloud.tencent.com/document/product/876/129835)明确指出，服务端 `api_key` 以管理员身份签发，拥有指定环境的数据流资源（数据库、云函数、云存储、托管等）的完整访问与操作权限。接口提供环境、名称、类型及有效期等参数，没有集合授权参数。
- [服务端访问说明](https://docs.cloudbase.net/faq/knowledge/anyservice-access-cloud-resources)指出数据库安全规则对服务端 API Key 不生效。因此 `ADMINONLY` 只拒绝客户端身份访问，不能阻止持有该环境管理员 API Key 的服务访问同环境 `jx_help_cms`。
- [CAM 自定义策略说明](https://docs.cloudbase.net/faq/sub-account/custom-policy)给出的是环境级隔离策略，没有提供本次 Node SDK 数据事务的集合级授权证明。不能据此假定换用 CAM 就解决集合隔离。

目前没有创建或读取 API Key，没有改变身份权限，没有业务写入，预览继续保持待初始化模式。单独新建一个 Key、缩短有效期、在代码中固定集合名称，都不等同于云平台强制的集合隔离。

建议先评估独立后台环境的可用额度与费用，在环境边界隔离帮助 CMS；未获授权不新建环境、不购买。若坚持复用当前环境，必须另行明确接受环境级访问范围，或取得并实测另一种支持当前事务需求的集合级身份方案。当前授权不包含放宽到整个环境。

后续步骤：

1. 核对专用运行身份的实际授权范围，优先只允许 `jx_admin_preview_records`；如平台只能提供环境级管理权限，先明确说明影响，不能直接启用。
2. 私密配置 `JX_STORAGE=cloudbase`、`JX_CLOUDBASE_ENV=jianxu-tools-d7ggoxvsq472cd602`、`JX_ADMIN_COLLECTION=jx_admin_preview_records`、`JX_ORIGIN` 为上述 HTTPS 源（无路径、无末尾斜杠）、独立 `JX_DATA_KEY`。保持 `JX_TRUST_PROXY=0`，直到网关来源头经过验证。
3. 在受控任务中执行 `node server/start.ts --init-owner`，用户自行录入新管理员凭据；账号名 3–80 字符、密码至少 14 字符、TOTP 密钥 40 位十六进制。此管理员与帮助 CMS 的 administrator 不共享认证。密码及密钥不进入 Git、镜像、截图或聊天；初始化后移除初始化变量。
4. 配置齐备后关闭待初始化模式，再验证真实 SDK 事务、登录、授权拒绝、会话撤销、反馈保存和持久性。

未完成：运行身份、私密配置、独立管理员初始化、真实数据库联调、持久化/并发/容量验收、正式域名及网关。备份、监控和邮件验收仍是上线门槛。待初始化模式健康检查不能算后台上线成功。PR #9 保持草稿，未合并 main，未改正式网站或帮助 CMS。
