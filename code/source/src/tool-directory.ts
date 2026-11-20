import type { Tool } from './domain/project'
import type { GuideStep } from './project-ui/FirstVisitGuide'

export type ToolDefinition = {
  path: Tool
  label: string
  description: string
  output: string
  guide: readonly GuideStep[]
}

export const tools: ToolDefinition[] = [
  {
    path: 'cleaning',
    label: '数据清洗',
    description: '去空格、查重复、修正异常值。',
    output: '预览变更并导出清洗后的表格。',
    guide: [
      ['导入表格', '选择文件和工作表'],
      ['选择操作', '点表头处理单列，在顶部处理多列或整表'],
      ['预览变更', '对照原值和清洗结果'],
      ['确认执行', '保存结果后可继续清洗或导出'],
    ],
  },
  {
    path: 'statistics',
    label: '数据统计',
    description: '按部门、科目等字段分组。',
    output: '生成求和、计数汇总表。',
    guide: [
      ['导入表格', '选择需要汇总的明细表'],
      ['选择字段', '指定分组列和金额列'],
      ['计算汇总', '核对各组金额与总计'],
      ['导出 XLSX', '下载汇总表'],
    ],
  },
  {
    path: 'chart',
    label: '图表制作',
    description: '按类别汇总金额并制作柱状图。',
    output: '导出 PNG 图片。',
    guide: [
      ['导入表格', '选择需要制图的明细表'],
      ['选择字段', '指定分组列和金额列'],
      ['生成柱状图', '检查类别顺序与金额'],
      ['导出 PNG', '将图表保存为图片'],
    ],
  },
  {
    path: 'attendance',
    label: '考勤核对',
    description: '核对班次、缺卡和打卡异常。',
    output: '导出考勤明细、工时表和天数统计。',
    guide: [
      ['导入考勤', '选择考勤文件，确认员工和月份'],
      ['确认规则', '设置班次与工作日'],
      ['核对与补充', '核对缺卡、重复打卡等异常'],
      ['预览并导出', '下载考勤明细、工时表和天数统计'],
    ],
  },
]
