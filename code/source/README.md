> 当前交付：V41 安全修复候选版。先读 [安全维护说明](docs/security-v41.md) 以及完整包根目录的 `records/V41-VALIDATION.md`。历史预览文档保留用于追溯。

# JX TOOLS

React、TypeScript、Vite；内联 Web Worker 处理文件，IndexedDB 保存 V4 本地项目及核对记录。当前为静态离线候选版；CloudBase 正式部署及账号后端仍按独立门禁推进。

冻结基线见 `docs/baseline/`。变更按 R03 审批。原始文件、数据行和明细不离开用户设备；可同步配置按 S06 授权。四条 P0 须通过人工核算。账号权益、订单、购买开关由服务端校验。S17、S21 等未闭环期间禁止新建支付订单。

仓库只收源码、文档和合成测试材料。真实凭据、用户表格、运行产物与本地备份不提交。管理员账号启用 2FA，人工凭据存项目负责人控制的密码管理器。生产密钥由服务端受控注入。

## 本地启动（Windows PowerShell）

安装 Node.js 24 LTS 后重新打开 PowerShell。在仓库根目录执行：

```powershell
node --version
npm.cmd ci
npm.cmd run dev
```

打开 http://127.0.0.1:5173/ ，应看到「JX TOOLS」及首页的四个工具入口。按 Ctrl+C 停止。产品公开名称固定为 JX TOOLS。

## 本地 CI 与预览部署

`npm.cmd run ci` 顺序执行 ESLint、D0 规则及 D1 导入导出测试与构建（包含 TypeScript 类型检查）。这就是本地 Git 阶段的 CI 入口，每次提交前手动运行。依赖锁定在 `package-lock.json`，干净环境先执行 `npm.cmd ci`。

构建结果在 `dist/`。用 `npm.cmd run preview` 在 http://127.0.0.1:4173/ 验证构建结果。云端预览按 [部署步骤](docs/10-deploy.md) 操作。

**代码进 Git，密钥不进 Git。** 只提交空白变量模板，不提交实际环境文件。以 `VITE_` 开头的值会进入浏览器构建包，只填公开信息。本地导入导出验证不需要账号、API 或密钥。
