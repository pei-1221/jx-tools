# 考勤与清洗重构说明

本次范围来自用户在当前会话对试岗月表、四次取卡、工时口径、补充记录、两表导出及布局的逐项确认。作为现有基线的实现补充，不改写冻结文档历史。

## 模块职责

| 位置 | 职责 |
|---|---|
| `domain/spreadsheet.ts` | 共用文件读写及多工作表XLSX生成，读取副本防止第三方解析器给原字节对象附加属性 |
| `domain/dates.ts` | 共用有效日期检查 |
| `domain/project.ts` | 统一输入/输出版本、来源链和显式流转；考勤工作区是可选扩展字段，兼容已有v2项目 |
| `domain/attendance-workbench/source.ts` | 员工区块月表适配；通用映射适配；错误和来源记录 |
| `domain/attendance-workbench/time.ts` | 秒级时间、区间并集、交集、扣除和展示换算 |
| `domain/attendance-workbench/rules.ts` | 规则、补充记录及保存草稿结构校验 |
| `domain/attendance-workbench/calculate.ts` | 纯计算，无DOM、下载或存储调用 |
| `domain/attendance-workbench/records.ts` | 补充记录的新增/修改/删除及前后快照 |
| `domain/attendance-workbench/reports.ts` | 符号、逐日/汇总表、两张导出工作表，同源于页面结果 |
| `attendance/RuleEditor.tsx` | 班次/窗口/日历配置 |
| `attendance/RecordsPanel.tsx` | 补充与审核表单 |
| `attendance/ResultView.tsx` | 月度符号表、工时表、筛选与符号配置 |
| `Attendance.tsx` | 四步流程与取卡依据面板 |
| `domain/cleaning-review.ts` | 只检查空格、重复、空值及明确无效日期，不做日期自动推断 |
| `CleaningPanel.tsx` | 清洗规则、人工修正、预览与执行；考勤修正时提供回到考勤校验入口 |

## 数据与更新

原始文件和所有源单元格留在现有Project/DataVersion中，不另建一套存储。四卡计算结果以既有attendance-detail/attendance-summary版本用于统计/图表流转。原始记录、选择记录、未采用原因分别保留；不删除重复按键。

`AttendanceState.workbench`保存版本号1的规则、补充记录、修改历史和符号。继续使用现有IndexedDB顺序保存、revision并发保护和普通/AES-GCM项目包。规则草稿允许暂时不完整；计算时再做严格语义校验。修改后清除当前结果引用和calculated状态，历史结果版本仍保留。

同源数据清洗后返回考勤，保留规则及补充记录，重新计算；绑定到不同来源时保留规则，清空不属于该源的补充记录。其他月份补充记录留在项目中，不参与当前月份计算。

新增厂商格式时实现标准AttendanceSource，不复制UI和计算；公共Excel/CSV解析、保护、保存恢复、预览和导出继续共用。旧P0计算接口暂留作旧版回归测试，不由新版页面调用；旧已计算项目需显式重算。
