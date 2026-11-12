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

## 弹窗视觉修正

用户反馈弹窗贴左上角、整体偏大。原因是Tailwind全局reset设置 margin:0，而弹窗没有显式恢复自动外边距。仅调整DayCalculationHelp和对应CSS：fixed/inset:0/margin:auto强制居中，宽880→800px，最大高度预留上下64px，收紧表格及段落间距；关闭按钮和底部按钮按确认图样式，说明文字精简为确认图版本，指标算法未改。

修正后186项测试、lint、类型检查和构建通过，构建产物包含居中规则；范围外src/tests/scripts摘要与df87a7a一致。系统Chromium仍因socket权限限制无法启动，不能声称像素级实测一致，浏览器实际显示待用户核对。main不变，未部署。
