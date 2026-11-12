# JX 数据工作台 · 考勤与清洗升级说明

这是可本地运行的验收候选代码。无需新增依赖；沿用现有React、Tailwind、React Router和SheetJS。尚未替换线上CloudBase文件。

## Windows 推荐：在新文件夹打开，保留原项目

完整压缩包包含：
- `source/`：当前完整源码、依赖锁、测试与文档；不含node_modules。
- `deploy/`：已构建的静态站点文件。
- `jx-workbench-attendance-cleaning-full.bundle`：从项目开始至本次提交的完整Git历史。
- `START-HERE.md`：操作说明。

可直接进入源码目录，安装原有依赖并启动：

```powershell
cd F:\Toolbox\git\jx-workbench-attendance-cleaning\source
npm ci
npm run dev
```

打开终端显示的本地地址。不要双击`index.html`运行开发源码。

如果使用Git完整历史，假设bundle已放在`F:\Toolbox\git`，在父目录执行：

```powershell
cd F:\Toolbox\git
git clone -b main .\jx-workbench-attendance-cleaning-full.bundle .\jx-workbench-attendance-cleaning
cd .\jx-workbench-attendance-cleaning
npm ci
npm run dev
```

两个方式任选一个，目标文件夹须尚不存在。压缩包内的bundle位于解压目录内，使用Git方式时先复制到上述父目录，或把命令中的路径改为它的真实位置。

## 验收顺序

1. 在旧工作台下载项目包备份。
2. 新工作台进入考勤，导入试岗原文件，确认**实际年月**，核对人数、记录数与导入问题。样本只有日号，不能由程序猜月份。
3. 确认本单位班次、休息日及中午间隔。默认四卡为09:00—12:00、14:00—18:00，共7小时，务必按实际更改。
4. 核对重复按键、缺卡、请假、休息日有卡。点击月表日期单元格查看全部打卡及取卡依据，补充后重新计算。
5. 导出并在WPS/Excel复开“考勤明细”和“工时表”；有待核对内容时文件明确标为核对稿。
6. 清洗单独测试预览、执行、撤销、重做；考勤无效日期可送去人工修正，再用“将结果送回考勤校验”。去重不会自动修正日期。
7. 下载项目包，测试刷新恢复、普通/加密包恢复。原始版本应仍然存在。

## 本次规则

工时限制在班次范围内，完整时段保留，缺卡时段待核对；应出勤不扣请假，宽限不补工时，迟到早退分钟口径可选。休息日有卡须人工审核，不自动变成加班。补充记录保留原因与修改历史。首版单套同日班次，不支持跨夜、复杂排班或工资计算。

## CloudBase 部署

通过本地验收后，可把`deploy/`文件夹**内部**的`index.html`和`assets/`上传到新的预览目录。两者须来自同一次构建，保留assets相对路径；不要先覆盖现有正式目录。部署后仍需检查资源加载、导入、下载和项目恢复。本次交付不自动部署。

## 维护与检查

```powershell
npm run ci
npm run build
```

业务拆分见`docs/architecture/attendance-workbench.md`，规则和验收见`docs/acceptance/attendance-workbench/README.md`。匿名测试夹具保留试岗月表的时间与布局，未包含原员工身份信息。原始试岗文件不在代码包内。
