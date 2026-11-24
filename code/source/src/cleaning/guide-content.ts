import menuShot from './help-shots/show-total.jpg?inline'
import totalShot from './help-shots/filtered-total.jpg?inline'
import type { HelpDocument } from '../help-admin/model'

export const cleaningGuideImages: Record<string, string> = { menuShot, totalShot }
export const cleaningGuide: HelpDocument = {
  schema: 1,
  categories: [
    { id: 'statement', title: '跟做一份账单' },
    { id: 'questions', title: '按问题查找' },
    { id: 'tools', title: '工具速查' },
  ],
  articles: [
    {
      id: 'filter-receipts', categoryId: 'statement', title: '从账单中筛出收款记录',
      steps: [
        { id: 'import', title: '打开账单', text: '点击「选择文件」，选中明细所在的工作表。若表格上方有标题或说明，用「表头行」选中字段名所在的行。', image: '' },
        { id: 'filter', title: '保留收款', text: '点「账务类型」表头，选「筛选」。方式选「等于」，在「筛选值」勾选「收款」，点击「预览」。核对行数后点「应用」。', image: '' },
      ],
      result: '本例有 8 条记录，筛选后留下 7 条收款。', related: ['filtered-total'],
    },
    {
      id: 'filtered-total', categoryId: 'questions', title: '筛选后怎么求和？',
      steps: [
        { id: 'show-total', title: '在收入列打开「显示合计」', text: '应用筛选后，点击「收入」表头，在菜单底部选择「显示合计」。', image: 'menuShot' },
        { id: 'read-total', title: '在表底核对行数和金额', text: '看「合计」行。左侧是筛选后的总行数，「收入」列下方是这些记录的金额之和。分多页时，合计涵盖全部筛选结果。', image: 'totalShot' },
      ],
      result: '示例账单保留 7 行，收入合计 3,535.99 元。表底合计供页面核对，导出文件只包含明细。', related: ['filter-receipts','total-types'],
    },
    {
      id: 'total-types', categoryId: 'tools', title: '显示合计与分组汇总怎么选？',
      steps: [
        { id: 'check', title: '核对一列金额', text: '在金额列表头选择「显示合计」。空单元格会跳过；若表底显示「含非数值」，请先检查这一列的文字或单位。再次打开表头菜单可选择「隐藏合计」。', image: '' },
        { id: 'group', title: '生成分类汇总表', text: '点击顶部「分组汇总」，选分组依据，统计方式选「求和」，再选求和列。预览并应用后，即可导出每组的汇总结果。', image: '' },
      ],
      result: '导出前核对表格里显示的是所需的明细或分组结果。', related: ['filtered-total'],
    },
  ],
}
