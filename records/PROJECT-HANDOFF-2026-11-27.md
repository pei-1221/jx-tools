# JX 工具箱第 24 版 Windows 验收交接

2026 年 11 月 27 日，项目负责人确认 Windows 第 24 版整包验收通过。账号、会员、考勤和数据清洗复用的对应代码已通过 PR #19 合入 `main`。本次交付止于仓库合并，腾讯云正式站发布需另行安排。[合并记录](https://github.com/pei-1221/jx-tools/pull/19) · [合并提交 f9fe8c5](https://github.com/pei-1221/jx-tools/commit/f9fe8c5da8acf9ef5db91c14c8f9d1d35c0d58dd)

## 接手先看

| 项目 | 核对依据 |
| --- | --- |
| 源码基线 | 按第 24 版复现时，检出 `f9fe8c5da8acf9ef5db91c14c8f9d1d35c0d58dd`。整包验收对应工作分支 `work/attendance-reuse-priority-20261126` 的功能提交为 `ef228500`。 |
| Windows 成品 | 项目负责人持有的 `JX-账号管理-Windows验收包.zip` 第 24 版，45,652,665 字节。各版沿用同名文件，请按下文 SHA-256 核对。 |
| 合并后验证 | 全项目 361 项测试通过。GitHub Quality #54 通过，包括依赖安装、项目 CI、依赖审计和离线版构建。[检查记录](https://github.com/pei-1221/jx-tools/actions/runs/46005983614) |
| 正式站交接 | 仓库根目录保留 11 月 25 日生产版本、部署包校验值和回退点。正式站排查请从该记录开始。[生产版本与开发进度](../HANDOFF.md#生产版本与开发进度--2026-11-25) |

## 整包验收范围

| 入口 | 已验收行为 |
| --- | --- |
| 账号 | 游客与账号的本机项目隔离。支持邮箱验证码登录、设置和修改密码、找回密码、换绑邮箱、退出其他设备及注销。Windows 包的验证码显示在本机命令窗口。 |
| 增值服务 | 三档套餐可预览金额、打开协议并手动勾选后确认。该流程为本地订单预览，真实支付仍待单独接入和验收。 |
| 考勤规则 | 支持保存并跨月复用排班规则、核对部门与人员范围、定位冲突、查看逐日工时。临时调班支持整班或指定时段，多组调班可一起预览、分别编辑。 |
| 考勤核对 | 补充记录、类型使用说明和批量模板各保留一个「事假」。旧项目及模板中的「请假」「一般请假」统一计入事假。原始事由和修改记录可追溯，年假、调休、病假、其他假各自统计。 |
| 数据清洗复用 | 可将已应用的清洗步骤保存为模板，换一批数据后复用并导出。考勤和数据清洗各有一次新账号试用，同一任务重复领取导出文件只计一次。 |

## 考勤人工复核

| 场景 | 应得到的结果 |
| --- | --- |
| 个人调休 | 原排应出勤 26 天，实际到岗 25 天，另 1 天获批全天调休。天数统计应为应出勤 26 天、出勤 25 天、调休 1 天，该日缺勤 0 天。 |
| 单位排休 | 生效规则预排全天休息，当日应出勤 0 天、0 小时。原排 09:00–12:00 和 14:00–18:00，上午正常到岗、下午由单位临时安排排休时，应出勤仍为 1 天、7 小时，出勤 0.5 天、认可工时 3 小时、排休工时 4 小时。旧模板的「确认休息」仍可导入。 |
| 事假归并 | 月内应出勤 26 天，每个工作日 7 小时。25 天正常到岗，另一天 09:00–10:00 旧记录填「请假」，10:00–12:00 填「事假」，14:00–18:00 正常到岗。两段覆盖整个上午，合计事假 0.5 天、3 小时。全月出勤 25.5 天，应出勤 182 小时、认可工时 179 小时，待确认 0 天。 |

复核时，在「补充记录」分别查看类型下拉和「使用说明」，再展开「天数统计」和「工时表」的休假明细。打开导出的 XLSX，对照同一员工、同一月份的结果。「休假合计」已包含事假，同一时段以新旧名称重复导入只计一次。旧项目恢复、同批及跨批判重、各假别的导出数值均有专项测试。[考勤验收用例](../code/source/tests/attendance-personal-leave-acceptance.test.ts)

## 运行、重建与校验

**运行成品。** 在 Windows x64 上将 ZIP 全部解压，双击与 `runtime`、`server`、`dist` 同目录的 `开始验收.cmd`，保持命令窗口开启。使用浏览器访问窗口给出的本机地址。逐项操作见包内 `验收说明.txt`。

**重建同一验收包。** 准备 Python 3 及第 23 版原始 Windows ZIP（45,614,810 字节，文件 SHA-256 为 `fd3969ecdcce366925d6ebbbfe33b3577ebefd9abceba99196128c5f4acb1bb1`），检出上述合并提交。在仓库根目录运行以下 PowerShell 命令，把示例路径换为实际路径。脚本默认使用第 23 版配方，因此这里显式指定第 24 版配方。两份同名 ZIP 分别放在 v23、v24 目录。[重建脚本](../code/source/scripts/package-account-trial-rest-v23.py) · [第 24 版配方](../code/source/docs/acceptance/attendance-personal-leave-v24/changes.json)

```powershell
$baseZip = 'C:\JX\v23\JX-账号管理-Windows验收包.zip'
$outputZip = 'C:\JX\v24\JX-账号管理-Windows验收包.zip'
py -3 code/source/scripts/package-account-trial-rest-v23.py --base $baseZip --output $outputZip --recipe code/source/docs/acceptance/attendance-personal-leave-v24/changes.json
(Get-FileHash -Algorithm SHA256 -LiteralPath $outputZip).Hash.ToLowerInvariant()
```

已交付 ZIP 及从留存的第 23 版原包重建的 ZIP，其 SHA-256 均为 `a3c17e10252723af6efa5df5698a8b5018b79d69dd37318d30eeb656fbfd26d2`。

**复跑源码检查。** 在 `code/source` 目录使用 Node.js 24.22.2，依次运行 `npm ci`、`npm run ci`、`npm run security:audit` 和 `node scripts/build-offline.mjs`。这四步与本次合并的 GitHub 检查一致。[工作流定义](../.github/workflows/quality.yml)
