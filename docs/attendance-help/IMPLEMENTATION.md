# 考勤帮助实现与维护

后续新增帮助编辑器的范围、云端接入条件和验证边界见 [ADMIN-EDITOR.md](ADMIN-EDITOR.md) 与 [ADMIN-ACCEPTANCE.md](ADMIN-ACCEPTANCE.md)。下文保留 PR #7 的原始交付记录，不代表编辑器已上线。

更新：2026-11-17。main 基线 `5a94659`，帮助分支本轮起点 `7b71048`；独立分支 `work/attendance-help-sop-2026-11-17`，PR #7。保留草稿，不合并、不部署。

## 实现范围

- 8 个阶段、29 个问题、92 个操作步骤，搜索、目录、关联问题、上下一节及重新打开新手指引。
- 帮助保持水平/垂直居中，右上角叉号关闭；关闭后保持原业务组件和状态。
- 本轮补齐 47 个真实截图场景。较原计划 41 个增加 6 张，避免将补卡单时点表单用于出勤确认、请假、外出、旷工、加班等时段说明。
- 图片通过 Vite 内联，可在单文件 HTML 中显示；浏览器验收逐一解码全部 92 处引用，点击可放大。
- 未修改取卡、天数、工时、原始数据、管理员后台或其他模块；保留原新手指引存储键。

## 证据与限制

[验收记录](ACCEPTANCE.md) 分开记录项目 CI、浏览器脚本、桌面操作和待验项。[场景索引](SCENES.md) 列出每张图片对应的章节与步骤；[来源清单](../../code/source/src/attendance/help-shots/manifest.json) 记录基线提交、实际选择器、浏览器、采集时间、像素尺寸和 SHA-256。

截图来自本机真实 Edge 的独立测试上下文，仅使用合成员工和测试文件。截图正文未重绘，仅在实际 DOM 边界外叠加红框。弹窗标注放在对应顶层 dialog 内，避免被遮罩盖住；标注向外留边，不压住按钮和文字。

同一场景的多步复用表示入口或控件位置相同，不等于所有业务分支都已逐项保存验证；请查验收记录的明确边界。Excel/WPS 操作没有用网页截图冒充。

## 本机启动

在仓库的 `code/source` 目录使用 Node.js 24：

```powershell
npm ci
npm run dev -- --port 5177
```

验收地址：<http://127.0.0.1:5177/#/attendance>。只绑定本机。端口已占用时直接使用已启动服务，不并行重复启动。

## 可重复的截图流程

先构建，再用预览服务采集，避免向 src 写入图片触发开发服务热更新而打断弹窗。

```powershell
npm run build
npm run preview -- --port 5178
```

另开终端，在 `code/source` 运行：

```powershell
$env:JX_BROWSER='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$env:JX_HELP_URL='http://127.0.0.1:5178'
node scripts/capture-attendance-help.mjs
node scripts/check-attendance-help-captures.mjs
```

`JX_HEADED=1` 可显示采集窗口。脚本自动生成虚构文件，按真实入口完成导入、规则、报表、核对、登记、批量、导出及普通备份恢复。确认弹窗仅在独立合成测试上下文接受；不会操作日常浏览器的项目。

目标不存在即报错，失败图放入 `evidence-attendance-help`，不打包进正式 help-shots。完整性门槛检查引用、来源、尺寸、PNG 和哈希；不能替代逐图语义核对。

## 帮助浏览器与离线验收

图片更新后重新构建：

```powershell
npm run ci
node scripts/build-offline.mjs
$env:JX_HELP_URL='http://127.0.0.1:5178/#/attendance'
$env:JX_HELP_RUN='web'
node scripts/browser-attendance-help.mjs
$env:JX_HELP_URL=([System.Uri](Join-Path (Get-Location).Path '..\..\jx-v41-offline.html')).AbsoluteUri+'#/attendance'
$env:JX_HELP_RUN='offline'
node scripts/browser-attendance-help.mjs
```

脚本分别写入 `evidence-attendance-help/web` 和 `offline`，失败返回非零；离线场景使用 file 协议及浏览器原生断网模式。不会将网页通过结果写成离线通过。单文件产物位于仓库根目录，不纳入 Git。

## 后续维护门槛

任何字段、按钮、默认值、规则说明、错误处理、流程或页面位置变化，必须同时核对新手指引、帮助正文、关联问题、截图和入口。PR 列出涉及的章节 ID、截图场景、来源版本及验证结果；不受影响也说明依据。保留旧已读记录，不为文案更新重置。

操作位置或表单类型变化时重新采集，不复用不匹配的图。新增图片必须更新来源清单与 SCENES.md，跑完整性检查，再检查 web/file 两种构建。注意内联真实 PNG 增加包体积，保留构建警告，不通过调高阈值隐藏；未来若分离在线资源与离线嵌入，仍须保证单文件不依赖网络。
