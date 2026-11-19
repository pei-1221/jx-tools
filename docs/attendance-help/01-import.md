# 第1章：如何导入考勤文件？

本章对应当前帮助的 import / formats / mapping / import-errors。截图来自 2026-11-17 本机 Edge，详细来源见 [场景索引](SCENES.md)。

## 1. 准备文件

准备打卡机导出的 XLSX、XLS 或 CSV，并保留原文件副本。JX 项目备份通过“恢复项目”打开，不能作为原始考勤表导入。

## 2. 选择文件

进入考勤工具，点击“选择文件”，选择原始考勤文件，等待读取结束。读入文件不等于完成计算。

![选择文件](../../code/source/src/attendance/help-shots/entry.png)

## 3. 选择工作表并确认年月

选择考勤记录所在工作表，切换后重新核对识别结果。区块月表只有日号时，必须填写原文件对应年月。例如原文件是2026年10月，不应因为电脑当前是11月而选择11月。

![选择工作表](../../code/source/src/attendance/help-shots/sheet.png)

![确认年月](../../code/source/src/attendance/help-shots/month.png)

## 4. 核对数据结构与字段

区块月表检查员工、月份和原始记录；通用表对应员工、日期和打卡时间列，每日上下班表分别对应上班和下班列。时间列包含完整日期时使用对应选项，避免另配错误日期列。

![对应字段](../../code/source/src/attendance/help-shots/mapping.png)

## 5. 抽查识别结果

打开“查看完整原表”，核实人数、部门、月份和打卡条数。抽查月初、月中、月末。重复打卡在导入时保留，是否采用由后续规则判断。读取问题先处理，不直接进入计算。

![核对原始数据入口](../../code/source/src/attendance/help-shots/import-preview.png)

## 6. 进入规则设置

点击“下一步：确认规则”。按钮不可用时先处理上方读取问题。完成标准：月份正确、员工范围一致、抽查时间一致、读取问题已处理。

![进入规则](../../code/source/src/attendance/help-shots/import-next.png)

接下来：支持哪些文件和表格结构；两次与四次打卡。相关问题：字段映射、读取错误、项目恢复。完整交互内容以 `src/attendance/help-content.ts` 为维护源，修改时同步本章和截图。
