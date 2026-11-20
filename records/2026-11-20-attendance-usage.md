# JX TOOLS 考勤使用统计接入

适用于 2026-11-20 首发用户站。新增文件独立于首页和帮助内容。使用专用云函数和文档集合，管理员通过 CloudBase 用户名、密码以及单独的统计管理员 UID 白名单查看报表。

## 生产接入顺序

1. 在上海环境 `jianxu-tools-d7ggoxvsq472cd602` 的「文档型数据库」新建集合 `jx_attendance_usage`，权限选仅管理员/服务端可读写。客户端通过云函数，不直接读写集合。
2. 在「云函数 → 函数管理」新建事件型 Node.js 云函数 `jx-attendance-usage`，入口 `index.main`。上传 `01-统计云函数.zip`，保存并安装依赖。代码已编译为 CommonJS，可使用与现有帮助函数兼容的 Node.js 运行时（Node 20 或以上）。设置 `USAGE_ENV_ID=jianxu-tools-d7ggoxvsq472cd602` 和 `USAGE_ADMIN_UIDS=你的管理员UID`。UID 取自本环境「身份认证」中你用于帮助后台的账号。多个授权 UID 用英文逗号分隔。只填本次获准查看统计的账号。
3. 在「HTTP 网关 → 域名及路由 → jianxutools.cn」保留现有根路径与帮助路由。新增两个单独的路径 `/api/public/config`、`/api/public/events`，都指向新云函数。仅这两条接收游客请求，网关保留用户站的 Origin 与 JSON 请求头。可在事件路由按访问量设置限频。访问 `https://jianxutools.cn/api/public/config` 应显示 `{"online":true}`。公开入口只提供配置和写入；报表须通过 CloudBase 登录后的 SDK 调用。
4. 在现有静态托管的**文件管理**将 `02-统计管理页.zip` 解压后的整个 `jx-usage-admin` 文件夹增量上传到根目录。最终层级是 `jx-usage-admin/index.html` 和 `jx-usage-admin/assets/…`。不要选择会替换整站文件的全量部署。首页、已发布帮助和用户导航均不需要重新部署。
5. 管理员单独打开 `https://jianxutools.cn/jx-usage-admin/index.html`，用上述白名单账号登录。未登录者只能看到登录页，其他账号不能取得报表。使用现有已登记的官网安全域名。当地运行的统一后台更新对应源码后，主管理员导航也有直达入口。

## 验收与口径

从另一浏览器打开官网，在「支持与反馈 → 匿名使用统计设置」自愿勾选后，进入考勤，用示例表完成导入和导出。刷新管理页，核对今天与近 7 天三项。重复导入同一日只计一次。关闭授权后停止发送，测试计数会计入真实报表，勿当作外部用户。一个跨日复用的浏览器在每天各计一次、在整周只计一次。没有授权的操作、取消与失败不会计入，接通前的访问不能补记。访问识别沿用已发布客户端考勤入口。多人共享浏览器、清理浏览器数据或换设备会影响与自然人的对应关系。

云端只存匿名浏览器标识的摘要、北京时间日期和步骤。公开写接口只接受首发版已有的统计协议字段；原始考勤表、工号与员工人数均不进入统计。事件来源检查与网关限频能减少误用，公开流量统计不作为付费或审计依据。将云函数环境变量 `USAGE_PAUSED=1` 可暂停采集，历史统计仍可查看。

## 构建

在 `code/source` 安装对应锁文件的依赖，设置 `VITE_HELP_ENV_ID` 为实际环境 ID，执行 `node scripts/build-usage.mjs`。将 `dist-usage/function` 的内容打包到函数 ZIP 根目录。另将 `dist-usage/jx-usage-admin` 保留一级目录打成静态增量 ZIP。函数沿用项目已有的 SDK 锁文件和许可清单。验收用例在 `tests/usage-stats.test.ts`。
