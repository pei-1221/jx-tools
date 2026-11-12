# 天数统计计算说明

基线：714bf03c94ead5f5019c37e5410c3217b6a33d7f；独立分支：work/attendance-days-help。

## 授权范围与实现

用户确认效果图后，只在天数统计“展开分类”右侧增加同样式“计算说明”按钮和说明弹窗。覆盖全部14项指标、半天划分、包含关系和单位区别。只读说明不保存项目、不改变任何考勤判定或导出。

新增 DayCalculationHelp.tsx 和独立命名空间CSS；ResultView.tsx仅增加导入和days分支中的组件挂载。使用原生dialog以支持模态焦点、Esc关闭和返回触发按钮；顶部关闭与底部“知道了”按钮；长内容内部滚动，适配窄屏。导航、原有按钮和表格布局保持原样，不实现效果图背景中示意性的其他导航。

## 验证

- npm run ci通过：lint、类型检查、186/186测试、生产构建。
- git diff --check通过；独立HTML构建通过。
- 与基线Git树逐文件摘要核对，src/tests/scripts中除上述3个展示文件外没有修改。
- 当前系统Chromium启动失败：socket() failed: Operation not permitted；实际浏览器点击、Esc、焦点恢复及窄屏滚动仍待用户验收，未宣称已通过。
- 沿用V41数据保护和原导出；main未变，未部署网站。
