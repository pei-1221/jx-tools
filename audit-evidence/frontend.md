# 前端清理、字体与浏览器验收

2026-11-19。核对主线 2f99c1f08a3f7b75298fce663549e82f06ff6a9d、用户提供的 jx-tools-web-2f99c1f-help.zip，以及仅应用本项清理的隔离副本。

## 发布包基准

| 检查 | 实测 |
| --- | --- |
| 上传 ZIP | 6,247,189 字节，SHA-256 为 fbf13574476c8fa517c825481745bb6bea5c9426cdb7d32ea4b8019b76f31995 |
| ZIP 展开 | 3 个文件，共 9,998,571 字节，只有入口 HTML、主 JS 和样式 CSS |
| 源码对应 | 核验 code/source 全部 391 个 Git blob，使用锁定依赖和公开 VITE_HELP_PUBLIC_URL 重建 |
| JS 对应 | index-poV43tJZ.js，9,874,196 字节，重建和上传 SHA-256 均为 54e85e2282635c02da3b5516dd2dfde4d26ab63e631eeaacc10a014c4930c9cd |
| CSS 对应 | index-D-Q8-NYK.css，123,965 字节，重建和上传 SHA-256 均为 745288eb3401abf6af46280b128532d62076d882b7155522c0f0f22a73513288 |
| HTML 对应 | 上传入口 410 字节，Linux 重建 398 字节。差异为 CRLF 及一个空白行，元素、属性、资源引用一致 |

原包的公开帮助读取地址路径为 /jx-help-preview。本项浏览器测试在本地进行并拦截外部请求。

## 删除依据

使用 Knip 5 扫描入口依赖图，将页面、内联 Worker、帮助云函数、脚本、测试及服务入口纳入扫描，再检查仓库内的静态引用、动态图片加载、事件字符串与运维文档。

- src/attendance/AttendanceTour.tsx 中的 reopenAttendanceTour 无调用者。真正的打开动作由 AttendanceHelp 在关闭弹窗后触发 jx-attendance-tour，监听者与路由重开逻辑均保留。帮助入口、业务流程、已读偏好与 47 个帮助场景保持可用。
- 原 src/admin/totp.ts 含两段代码。浏览器生成注册密钥的 enrollment 无调用者。Base32 编码原有管理命令调用者，候选将该命令改为使用服务端已有的等价编码后，才移除整份重复文件。生产镜像中的服务端命令因此也能在只复制 server 目录的情况下找到依赖。
- 人工排除仅由命令行调用的运维入口、动态 Worker、按文件名加载的帮助图片、同一文件内实际使用的导出，均未据静态工具提示直接删除。
- 清理专属对照在同一平台、同一配置下构建。前后网页文件均为 9,998,559 字节，离线 HTML 均为 13,290,053 字节，JS/CSS 哈希完全一致。打包器原已剔除这两处无调用代码，源码清理节省的发布包字节数为 0。追加许可证及业务修复的最终候选体积另计。

## 字体及来源

| 用途 | 字体及来源 | 本项目使用方式 |
| --- | --- | --- |
| 网页主体 | Segoe UI、Microsoft YaHei（Windows），PingFang SC（Apple），system-ui、sans-serif（浏览器） | src/style.css 声明设备端匹配顺序 |
| 框架补充的西文和 Emoji | -apple-system、BlinkMacSystemFont、Segoe UI、Roboto、Helvetica Neue、Noto Sans、Arial、sans-serif、Apple Color Emoji、Segoe UI Emoji、Segoe UI Symbol、Noto Color Emoji | 编译后 Tailwind CSS 的系统字体回退栈，按设备可用性选择 |
| 框架等宽字体 | ui-monospace、SFMono-Regular、Menlo、Monaco、Consolas、Liberation Mono、Courier New、monospace | 编译后 CSS 的等宽回退栈 |
| 导出考勤报表 | 微软雅黑 | xlsx-report.ts 为工作表样式写入字体名称，字体由打开文件的设备提供 |
| 图标和操作配图 | 内联 SVG、PNG 帮助图片 | 浏览器按图形和位图绘制 |

源码树、上传 ZIP、清理后的 JS/CSS 及网页请求核对均未发现分发字体文件、@font-face、Data URL 字体或外部字体服务请求。原包的字体文件占用 0 字节。Microsoft 明确允许网页发布者在 CSS 中指定 Windows 自带字体名称。Apple 字体清单可核实 PingFang SC 随系统提供。以上依据适用于这里实测的设备端引用；嵌入和分发字体文件需要另行核查。

- Microsoft 字体 FAQ 的 Web 一节，https://learn.microsoft.com/en-us/typography/fonts/font-faq
- Apple 随 macOS Sonoma 提供的字体，https://support.apple.com/en-ie/108939

## 清理后的真实浏览器回归

使用 Chromium headless shell 153.0.8010.0、Playwright、合成文件及临时浏览器配置。桌面宽度 1440/1885，窄屏宽度 390。

| 验证 | 结果 |
| --- | --- |
| 静态网页，四个工具 | 清洗、统计、图表、考勤各导入一份合成 CSV 成功。各页面 SVG 图标存在，无页面异常，无字体请求，浏览器 FontFaceSet 中网页字体数均为 0 |
| 静态网页，考勤帮助 | 桌面和窄屏都能打开帮助、加载真实内置 PNG、放大和关闭。390 像素宽度按既有设计显示电脑端考勤提示，页面宽度 390，无水平溢出 |
| 离线帮助脚本 | 21 项断言通过，8 阶段、29 个问题、92 个步骤、47 个不同场景全部解码。跳过后刷新、从帮助重开指引、焦点返回、窄屏搜索、Esc 关闭等通过。HTTP 请求 0，页面错误 0 |
| 离线导入反馈脚本 | 4 个工具的桌面场景、清洗窄屏场景共 5 组通过，取消 30,000 行 CSV 导入时原项目保留；考勤还验证小表导入后刷新恢复入口 |
| 离线新手指引脚本 | 首次提示、重开、真实阶段切换、弹窗内 Esc 隔离、旧用户偏好、离线条件均通过 |

以上浏览器结论针对实测 Chromium 与本地静态文件。线上网关、Windows Edge、macOS 系统原生字体外观和 Excel/WPS 桌面打开行为另行核验。

## 加入业务修复和许可证后的浏览器复验

候选主 JS 的 SHA-256 为 fe8ee597db8ff46a82fc6b700527314bd95d26b7b0ffc1d4013ec8b9dea9c0be，CSS 与上传包相同。此构建重跑四个工具桌面及考勤窄屏共五组静态页面检查，全部打开，四个桌面工具均成功导入，无页面异常及字体请求。

用本地模拟的公开帮助接口直接驱动浏览器，按以下顺序打开、关闭再打开帮助。所有请求均在本地拦截。

| 返回内容 | 浏览器显示结果 |
| --- | --- |
| 首次访问，正文引用的上传图缺少对应链接 | 保留内置《如何导入考勤文件？》及 5 个步骤配图 |
| 正文和允许来源的上传图链接齐全 | 切换到合成的云端正文，解码配图成功 |
| 下次打开，新正文携带未获准来源的图片地址 | 保留前一次可读的云端正文和图片，浏览器未向被拒来源发起请求 |
| 再次打开，新正文缺少上传图链接 | 继续显示前一次完整的云端正文和图片 |

最终静态 ZIP 的文件哈希与原包比对见 package-hashes.json。最终 Chromium 静态及缺图回退结果见 browser-final.json 和 browser-help-final.json。
