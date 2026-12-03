import type { EditableArticle, HelpDocument } from '../help-admin/model.ts'

export const statisticsImageIds = new Set(['book-transfer-one', 'book-transfer-two', 'book-transfer-three', 'book-transfer-four', 'fields', 'period', 'result', 'detail', 'cross', "book-addBook", "book-adjacent", "book-amount", "book-apart", "book-apply", "book-avg", "book-backStats", "book-basisSelect", "book-col", "book-confirm", "book-count", "book-date", "book-denField", "book-detail", "book-export", "book-filter", "book-filterApply", "book-flowFields", "book-flowMonth", "book-format", "book-fromModule", "book-generate", "book-getFile", "book-import", "book-managecopy", "book-managedelete", "book-manageedit", "book-max", "book-mergePreview", "book-mergeTool", "book-min", "book-mom", "book-monthDiff", "book-multiFilter", "book-numField", "book-open", "book-period", "book-periodApply", "book-rank", "book-rankBasis", "book-rankOrder", "book-ratio", "book-restoreFilter", "book-reuse", "book-row", "book-save", "book-saveName", "book-share", "book-sheet", "book-sortMenu", "book-source", "book-sum", "book-supplement", "book-trace", "book-uniq", "book-uniqSelect", "book-valid", "book-views", "book-width", "book-yearDiff", "book-yoy", "book-ytd", "book-ytdRange", "book-zip"])
export const targetNames = {
  file: '选择或更换文件', source: '使用的数据', fields: '字段设置',
  period: '显示期间', cross: '交叉统计', export: '导出',
}
type Step = [string, string, string?]
function article(categoryId: string, id: string, title: string, steps: Step[], result: string, related: string[] = []): EditableArticle {
  return { categoryId, id, title, result, related, steps: steps.map(([title, text, image], i) =>
    ({ id: id + '-' + i, title, text, image: image ? 'builtin:' + image : '' })) }
}
export const metricGroups: Record<string,string> = {"metrics-sum": "常用指标", "metrics-count": "常用指标", "metrics-valid": "常用指标", "metrics-avg": "常用指标", "metrics-max": "常用指标", "metrics-min": "常用指标", "metrics-uniq": "常用指标", "metrics-uniqSelect": "常用指标", "metrics-share": "占比与比值", "metrics-basisSelect": "占比与比值", "metrics-ratio": "占比与比值", "metrics-numField": "占比与比值", "metrics-denField": "占比与比值", "metrics-monthDiff": "期间比较", "metrics-mom": "期间比较", "metrics-yearDiff": "期间比较", "metrics-yoy": "期间比较", "metrics-ytd": "累计与排名", "metrics-ytdRange": "累计与排名", "metrics-rank": "累计与排名", "metrics-rankBasis": "累计与排名", "metrics-rankOrder": "累计与排名"}
export const questionArticles: Record<string,string> = {"faq-0": "period", "faq-1": "filter", "faq-2": "metrics", "faq-3": "metrics", "faq-4": "metrics", "faq-5": "reuse", "faq-6": "metrics", "faq-7": "supplement", "faq-8": "export"}
export const statisticsImageSizes: Record<string,[number,number]> = {
  "builtin:book-transfer-four": [
    1775,
    1066
  ],
  "builtin:book-getFile": [
    1593,
    990
  ],
  "builtin:book-ytdRange": [
    1593,
    1424
  ],
  "builtin:book-ratio": [
    1593,
    1433
  ],
  "builtin:book-addBook": [
    1593,
    990
  ],
  "builtin:book-amount": [
    1593,
    1343
  ],
  "builtin:book-generate": [
    1593,
    990
  ],
  "builtin:book-rank": [
    1593,
    1421
  ],
  "builtin:book-period": [
    1593,
    1130
  ],
  "builtin:book-trace": [
    1593,
    990
  ],
  "builtin:book-transfer-three": [
    1775,
    929
  ],
  "builtin:book-confirm": [
    1593,
    990
  ],
  "builtin:book-max": [
    1593,
    1343
  ],
  "builtin:book-avg": [
    1593,
    1343
  ],
  "builtin:book-managecopy": [
    1593,
    990
  ],
  "builtin:book-width": [
    1593,
    1051
  ],
  "builtin:book-rankBasis": [
    1593,
    1421
  ],
  "builtin:book-ytd": [
    1593,
    1424
  ],
  "builtin:book-sum": [
    1593,
    1343
  ],
  "builtin:book-denField": [
    1593,
    1433
  ],
  "builtin:book-rankOrder": [
    1593,
    1421
  ],
  "builtin:book-export": [
    1593,
    990
  ],
  "builtin:book-mergePreview": [
    1593,
    1048
  ],
  "builtin:book-uniq": [
    1593,
    1424
  ],
  "builtin:book-monthDiff": [
    1593,
    1343
  ],
  "builtin:book-views": [
    1593,
    990
  ],
  "builtin:book-min": [
    1593,
    1343
  ],
  "builtin:book-format": [
    1593,
    990
  ],
  "builtin:book-multiFilter": [
    1593,
    1164
  ],
  "builtin:book-flowFields": [
    1593,
    1424
  ],
  "builtin:book-sheet": [
    1615,
    269
  ],
  "builtin:book-yearDiff": [
    1593,
    1343
  ],
  "builtin:book-backStats": [
    1593,
    1048
  ],
  "builtin:book-basisSelect": [
    1593,
    1424
  ],
  "builtin:book-count": [
    1593,
    1343
  ],
  "builtin:book-row": [
    1593,
    1231
  ],
  "builtin:book-manageedit": [
    1593,
    990
  ],
  "builtin:book-mergeTool": [
    1593,
    1048
  ],
  "builtin:book-col": [
    1593,
    1343
  ],
  "builtin:book-apart": [
    1593,
    1130
  ],
  "builtin:book-detail": [
    1593,
    990
  ],
  "builtin:book-valid": [
    1593,
    1343
  ],
  "builtin:book-restoreFilter": [
    1593,
    1278
  ],
  "builtin:book-filter": [
    1593,
    1164
  ],
  "builtin:book-adjacent": [
    1593,
    1130
  ],
  "builtin:book-reuse": [
    1593,
    990
  ],
  "builtin:book-uniqSelect": [
    1593,
    1424
  ],
  "builtin:book-open": [
    1593,
    1051
  ],
  "builtin:book-saveName": [
    1593,
    990
  ],
  "builtin:book-source": [
    1593,
    1051
  ],
  "builtin:book-import": [
    1593,
    523
  ],
  "builtin:book-share": [
    1593,
    1424
  ],
  "builtin:book-date": [
    1593,
    1343
  ],
  "builtin:book-sortMenu": [
    1593,
    1051
  ],
  "builtin:book-supplement": [
    1593,
    1051
  ],
  "builtin:book-transfer-two": [
    1775,
    929
  ],
  "builtin:book-periodApply": [
    1593,
    1130
  ],
  "builtin:book-yoy": [
    1593,
    1334
  ],
  "builtin:book-mom": [
    1593,
    1343
  ],
  "builtin:book-zip": [
    1593,
    990
  ],
  "builtin:book-fromModule": [
    1593,
    1276
  ],
  "builtin:book-managedelete": [
    1593,
    990
  ],
  "builtin:book-save": [
    1593,
    990
  ],
  "builtin:book-apply": [
    1593,
    1424
  ],
  "builtin:book-transfer-one": [
    1775,
    929
  ],
  "builtin:book-filterApply": [
    1593,
    1164
  ],
  "builtin:book-flowMonth": [
    1593,
    1129
  ],
  "builtin:book-numField": [
    1593,
    1433
  ]
}
export const statisticsGuide: HelpDocument = {
  "schema": 1,
  "categories": [
    {
      "id": "import",
      "title": "导入文件"
    },
    {
      "id": "scope",
      "title": "数据筛选"
    },
    {
      "id": "periods",
      "title": "显示期间"
    },
    {
      "id": "fields",
      "title": "字段设置"
    },
    {
      "id": "export",
      "title": "导出文件"
    },
    {
      "id": "workflow",
      "title": "从导入到导出完整操作流程"
    },
    {
      "id": "support",
      "title": "使用帮助"
    }
  ],
  "articles": [
    {
      "categoryId": "import",
      "id": "direct",
      "title": "直接导入文件",
      "steps": [
        {
          "id": "direct-import",
          "title": "选择工作簿",
          "text": "手里已有流水文件，第一次做统计\n点击「选择文件」，打开 XLSX、XLS 或 CSV。跟做示例时选「月度收支示例.xlsx」。",
          "image": "builtin:book-import"
        },
        {
          "id": "direct-source",
          "title": "核对使用的数据",
          "text": "确认统计的文件和工作表\n看顶部文件名和「使用的数据」。本例应为「收支流水」，6 行、4 列。选错时先更换文件或选择正确版本，再设置报表。",
          "image": "builtin:book-source"
        }
      ],
      "result": "顶部显示正确的文件、工作表和数据行数。",
      "related": []
    },
    {
      "categoryId": "import",
      "id": "other",
      "title": "从其他模块导入",
      "steps": [
        {
          "id": "transfer-one",
          "title": "打开「数据与项目」",
          "text": "在数据清洗页确认清洗操作已应用，点击文件栏右侧的「数据与项目」。",
          "image": "builtin:book-transfer-one"
        },
        {
          "id": "transfer-two",
          "title": "展开「用于其他工具」，选择共享的数据",
          "text": "点击「用于其他工具」。这次要统计刚清洗好的流水，在「选择要共享的数据」中选「结果 · 清洗结果 · 收支流水」。如果要分析原表，可选「当前输入」。",
          "image": "builtin:book-transfer-two"
        },
        {
          "id": "transfer-three",
          "title": "点击「用于统计」",
          "text": "在所选版本下面点击「用于统计」。若出现版本确认框，核对后点「确定」，进入数据统计。",
          "image": "builtin:book-transfer-three"
        },
        {
          "id": "transfer-four",
          "title": "核对「使用的数据」",
          "text": "在统计页顶部核对文件名和数据版本。本例应显示「V2 · 清洗结果 · 收支流水」，共 7 行。确认后即可设置报表。",
          "image": "builtin:book-transfer-four"
        }
      ],
      "result": "使用的数据指向刚应用的清洗结果。",
      "related": []
    },
    {
      "categoryId": "import",
      "id": "supplement",
      "title": "补充数据并返回统计",
      "steps": [
        {
          "id": "supplement-supplement",
          "title": "打开补充数据",
          "text": "统计到一半，发现少了一张表\n点击「补充数据」进入本项目的数据清洗。先确认要追加的是新业务记录，还是要给已有记录补充一列。",
          "image": "builtin:book-supplement"
        },
        {
          "id": "supplement-mergeTool",
          "title": "选择合并表",
          "text": "同一份报表里的交易分散在两个文件里\n在清洗工具栏点「合并表」。两张表各存一部分同类交易时选上下追加，核对列名、单位和收支方向。需要按单据号补入字段时，使用能唯一对应业务记录的匹配字段。",
          "image": "builtin:book-mergeTool"
        },
        {
          "id": "supplement-mergePreview",
          "title": "检查预览并应用",
          "text": "怎样确认追加到了正确的列？\n选择来源工作表或文件，点击「预览」。核对列名、前后行数及金额所在列，再点击「应用」。两张表缺少共同业务口径时，先确定可比的维度与单位，再决定如何整理。",
          "image": "builtin:book-mergePreview"
        },
        {
          "id": "supplement-backStats",
          "title": "返回数据统计",
          "text": "清洗结果已经应用，怎样接着做统计？\n点击「返回数据统计」。核对顶部「使用的数据」是否为刚生成的清洗结果，再核对参与计算的行数。",
          "image": "builtin:book-backStats"
        }
      ],
      "result": "检查版本和行数，确认新增记录已进入报表。",
      "related": []
    },
    {
      "categoryId": "scope",
      "id": "filter",
      "title": "数据筛选",
      "steps": [
        {
          "id": "filter-filter",
          "title": "选择参与计算的记录",
          "text": "只想统计收入，排除支出\n点击「数据筛选」，在「收支类型」里保留收入，取消支出。这个条件会改变合计、环比和累计的计算范围。",
          "image": "builtin:book-filter"
        },
        {
          "id": "filter-multiFilter",
          "title": "组合多个条件",
          "text": "只看特定月份内的收入怎么办？\n在收支类型保留收入，在日期中保留所需月份。同一字段勾选的值任选其一即可，跨字段的条件要同时满足。日期在这里被排除后，该月份也不能作为环比参照。",
          "image": "builtin:book-multiFilter"
        },
        {
          "id": "filter-filterApply",
          "title": "应用筛选",
          "text": "确认预览符合要求后保留条件\n点击「应用」。示例 6 笔流水中有 3 笔收入；只筛收入后，应有 3 条参与计算。若要按收入和支出核对整份示例，请保留两类。",
          "image": "builtin:book-filterApply"
        },
        {
          "id": "filter-restoreFilter",
          "title": "恢复全部记录",
          "text": "怎样把刚才排除的记录加回来？\n重新打开「数据筛选」，把受限字段中的值全部勾回，点击「应用」。用示例核对，参与计算应恢复至 6 条。",
          "image": "builtin:book-restoreFilter"
        }
      ],
      "result": "筛选后的参与计算条数与所选业务范围一致。",
      "related": []
    },
    {
      "categoryId": "periods",
      "id": "period",
      "title": "显示期间",
      "steps": [
        {
          "id": "period-period",
          "title": "选择展示月份",
          "text": "只看 3 月，同时保留 2 月作比较\n打开「显示期间」，只勾 2026-03。1、2 月的数据仍可参与环比和累计；报表与导出只展示所选月份。",
          "image": "builtin:book-period"
        },
        {
          "id": "period-adjacent",
          "title": "勾选连续月份",
          "text": "需要看 1 至 2 月的报表\n勾选 2026-01 和 2026-02，取消 2026-03，点击「应用」。跨年时以年月为准。",
          "image": "builtin:book-adjacent"
        },
        {
          "id": "period-apart",
          "title": "勾选不连续月份",
          "text": "只对照 1 月与 3 月\n保留 2026-01、2026-03，取消 2026-02，再应用。3 月的环比仍以上一个自然月 2 月为参照。",
          "image": "builtin:book-apart"
        },
        {
          "id": "period-periodApply",
          "title": "应用月份",
          "text": "切换视图前保留月份选择\n点右侧「应用」。示例未做数据筛选时应显示 6 条参与计算、2 条当前展示。再切换交叉统计核对月份。",
          "image": "builtin:book-periodApply"
        }
      ],
      "result": "应用后检查显示月份、参与计算条数和当前展示条数。",
      "related": []
    },
    {
      "categoryId": "fields",
      "id": "layout",
      "title": "字段布局",
      "steps": [
        {
          "id": "layout-open",
          "title": "打开字段设置",
          "text": "先确定这张报表要回答什么\n想按月查看收入、支出并比较上月时，先打开「字段设置」。选项展开在工具栏下方，结果会随选择预览。",
          "image": "builtin:book-open"
        },
        {
          "id": "layout-row",
          "title": "行字段",
          "text": "每一行代表什么？\n按月查看时，行字段只勾「日期」，期间字段也选日期。按部门汇总时选部门；同时选多个行字段，会按这些字段的组合分组。",
          "image": "builtin:book-row"
        },
        {
          "id": "layout-col",
          "title": "列字段",
          "text": "哪些类别需要横向比较？\n要把收入与支出并排看，列字段选「收支类型」。应用后切到「交叉统计」查看两组列；只需纵向汇总时可选「无列字段」。",
          "image": "builtin:book-col"
        },
        {
          "id": "layout-amount",
          "title": "数值字段",
          "text": "对哪一列求和或取平均？\n做收支报表选「金额」，分析销量时选数量列。金额和笔数回答的问题不同，选完核对结果表头显示的是哪一个字段。",
          "image": "builtin:book-amount"
        },
        {
          "id": "layout-date",
          "title": "期间字段",
          "text": "以哪个日期判断月份？\n示例选「日期」。若表里同时有开票日期和收款日期，做回款统计时应选收款日期；月度分组、同比、环比和累计都会受它影响。",
          "image": "builtin:book-date"
        },
        {
          "id": "layout-apply",
          "title": "应用设置",
          "text": "什么时候可以切换视图？\n核对行、列、数值、期间和指标后点击「应用」。预览时仍可改选，点「取消」会放弃本次修改。应用后再切到交叉统计或导出。",
          "image": "builtin:book-apply"
        }
      ],
      "result": "报表的行、列、数值和日期均符合统计口径。",
      "related": []
    },
    {
      "categoryId": "fields",
      "id": "metrics",
      "title": "统计指标",
      "steps": [
        {
          "id": "metrics-sum",
          "title": "合计",
          "text": "本月收入一共多少？\n对本组有效金额求和。示例 3 月收入为 1,500 元，支出为 −500 元，两者相加得到本月净额 1,000 元。",
          "image": "builtin:book-sum"
        },
        {
          "id": "metrics-count",
          "title": "记录条数",
          "text": "一共发生几笔业务？\n统计该组业务记录的条数。示例 3 月有一笔收入、一笔支出，共 2 条。金额缺失的业务记录仍可计入记录条数。",
          "image": "builtin:book-count"
        },
        {
          "id": "metrics-valid",
          "title": "有效数值个数",
          "text": "有几笔业务填写了可计算的金额？\n只统计数值字段中可参与计算的记录。金额 0 计作一个，空值或不可转换的文字不计；将它与记录条数对照，可发现漏填金额。",
          "image": "builtin:book-valid"
        },
        {
          "id": "metrics-avg",
          "title": "平均值",
          "text": "平均每笔是多少？\n将本组有效数值的合计除以有效数值个数。想看平均每笔收入，可先限定收支类型为收入，避免支出负数拉低结果。",
          "image": "builtin:book-avg"
        },
        {
          "id": "metrics-max",
          "title": "最大值",
          "text": "本组数值最高的是哪笔？\n比较有效数值，取其中最大的一个。若支出记录为负数，−300 比 −500 大；按付款规模找最大支出时，要留意金额正负号。",
          "image": "builtin:book-max"
        },
        {
          "id": "metrics-min",
          "title": "最小值",
          "text": "哪笔付款金额最负？\n取本组最小的有效数值。示例三笔支出为 −300、−400、−500 元，跨三个月只看支出时，最小值是 −500 元。",
          "image": "builtin:book-min"
        },
        {
          "id": "metrics-uniq",
          "title": "去重计数",
          "text": "出现过多少种不同的值？\n先勾「去重计数」，再指定去重字段。适用于数客户、单据或类别：同一个值出现多次只计一次。",
          "image": "builtin:book-uniq"
        },
        {
          "id": "metrics-uniqSelect",
          "title": "去重字段",
          "text": "按什么认定是同一个？\n示例选「收支类型」，三个月共有收入和支出两种。要数不同单据，应选单据编号；两笔金额相同的业务也可能是两张单据。",
          "image": "builtin:book-uniqSelect"
        },
        {
          "id": "metrics-share",
          "title": "占比",
          "text": "某组金额占参照合计的多少？\n先勾「占比」，再选占行、占列或占总计。收支混在一起时正负会抵消，想看各类收入的构成，可先筛选收入。",
          "image": "builtin:book-share"
        },
        {
          "id": "metrics-basisSelect",
          "title": "占比基准",
          "text": "分母是行合计、列合计还是总计？\n占行合计适合看一行内各类构成，占列合计适合看一列内各组贡献，占总计用于看该组在全部当前展示金额中的份额。用同一范围复算分母。",
          "image": "builtin:book-basisSelect"
        },
        {
          "id": "metrics-ratio",
          "title": "合计之比",
          "text": "两个数值字段合计后是什么比例？\n例如要算毛利率，先勾选「合计之比」，分别选择毛利额与销售额。有两个可对应的数值字段时使用；本示例只有金额一列。",
          "image": "builtin:book-ratio"
        },
        {
          "id": "metrics-numField",
          "title": "分子（求和）",
          "text": "比例上方应放哪一列？\n以毛利率为例，分子选毛利额。工具先汇总本组毛利，再除以分母合计，适用于汇总后的整体比率。",
          "image": "builtin:book-numField"
        },
        {
          "id": "metrics-denField",
          "title": "分母（求和）",
          "text": "用什么总量作为比较基数？\n以毛利率为例，分母选销售额。同组毛利合计 20、销售额合计 100，则为 20%；分母合计为 0 时没有可计算的比率。",
          "image": "builtin:book-denField"
        },
        {
          "id": "metrics-monthDiff",
          "title": "环比差额",
          "text": "3 月收入比 2 月多了多少钱？\n勾选「环比差额」，同组本月合计减上月合计。示例 3 月收入 1,500 元，2 月收入 1,200 元，差额为 300 元。点 300 可查回两个月的明细。",
          "image": "builtin:book-monthDiff"
        },
        {
          "id": "metrics-mom",
          "title": "环比增长率",
          "text": "3 月收入比 2 月增长了百分之几？\n按月比较，增长率为（本月 − 上月）÷ 上月。示例收入增加 300 元，除以上月的 1,200 元，得到 25%。上月为 0 时无法计算增长率。",
          "image": "builtin:book-mom"
        },
        {
          "id": "metrics-yearDiff",
          "title": "同比差额",
          "text": "比去年同月多了多少钱？\n选择「同比差额」，比较本月与上年同月的同组金额。示例没有 2025 年同期流水，因此无法得出 2026 年 3 月的同比差额。",
          "image": "builtin:book-yearDiff"
        },
        {
          "id": "metrics-yoy",
          "title": "同比增长率",
          "text": "比去年同月增长了百分之几？\n本年同月与上年同月的差额除以上年同月合计。适合有季节性的业务；先确认去年同月有同口径数据，且作为分母的金额不为 0。",
          "image": "builtin:book-yoy"
        },
        {
          "id": "metrics-ytd",
          "title": "累计合计",
          "text": "从年初到本月累计收了多少？\n勾选「累计合计」。示例从 1 月到 3 月的收入为 1,000、1,200 和 1,500 元，3 月收入行的累计金额为 3,700 元。",
          "image": "builtin:book-ytd"
        },
        {
          "id": "metrics-ytdRange",
          "title": "累计范围",
          "text": "从哪个月开始累加？\n当前累计范围为「本年累计」。从该行所属年份的 1 月累加到该月，分别计算每个分组；跨年重新开始。只展示 3 月时仍可使用参与计算的 1、2 月记录。",
          "image": "builtin:book-ytdRange"
        },
        {
          "id": "metrics-rank",
          "title": "排名",
          "text": "同月哪些组排在前面？\n勾选「排名」后选择排名依据和顺序。例如按部门比较当月销售额，依据选金额合计，顺序选从高到低。相同数值并列。",
          "image": "builtin:book-rank"
        },
        {
          "id": "metrics-rankBasis",
          "title": "排名依据",
          "text": "按规模、平均水平还是有效笔数排名？\n按金额合计排体现总规模；按平均值排体现平均每笔水平；按有效数值个数排体现有效记录的多少。同一组用不同依据可能得到不同名次。",
          "image": "builtin:book-rankBasis"
        },
        {
          "id": "metrics-rankOrder",
          "title": "排名顺序",
          "text": "数值大还是数值小排在前面？\n收入高的排前面，选从高到低。支出记负数且付款规模大的排前面，选从低到高，例如 −500 排在 −300 前。",
          "image": "builtin:book-rankOrder"
        }
      ],
      "result": "用同一组、同一期间的原始记录复核选中的指标。",
      "related": []
    },
    {
      "categoryId": "fields",
      "id": "read",
      "title": "查看与核对统计结果",
      "steps": [
        {
          "id": "read-views",
          "title": "切换统计视图",
          "text": "如何把收入和支出放到相邻列？\n先应用字段、筛选和期间设置，再点「交叉统计」。选用收支类型作为列字段，即可横向查看。切回「分组汇总」可纵向核对相同月份。",
          "image": "builtin:book-views"
        },
        {
          "id": "read-sortMenu",
          "title": "按结果排序",
          "text": "快速找到金额最大的一组\n点击目标列表头下拉按钮，选择排序方向。金额列可从大到小排序，日期列可按升序或降序排列；再次打开当前排序列的菜单可以恢复默认顺序。",
          "image": "builtin:book-sortMenu"
        },
        {
          "id": "read-width",
          "title": "调整列宽",
          "text": "长摘要、字段名显示不全\n拖动目标列表头右缘调整宽度，双击边缘按内容适配。",
          "image": "builtin:book-width"
        },
        {
          "id": "read-trace",
          "title": "核对明细",
          "text": "追到某一笔金额或查增长率的参照期\n点击结果单元格。期间比较可以分别查看本期与参照期流水，按源行、日期和摘要核对。日期与时间按源表显示格式查看。",
          "image": "builtin:book-trace"
        }
      ],
      "result": "可以从一个汇总数定位其源记录。",
      "related": []
    },
    {
      "categoryId": "export",
      "id": "export",
      "title": "直接导出",
      "steps": [
        {
          "id": "export-export",
          "title": "打开导出报表",
          "text": "在哪里导出当前交叉统计？\n先应用设置，只展示 2026-03，切换到「交叉统计」。确认显示月份后，点击统计工具栏右上角的「导出」。",
          "image": "builtin:book-export"
        },
        {
          "id": "export-format",
          "title": "选择文件格式",
          "text": "要用 WPS 打开并继续核对，选什么格式？\n在「导出报表」里核对视图为「交叉统计」、范围为「当前展示范围」，文件格式选择「XLSX 工作簿」。需要纯文本交换数据时可选 CSV。",
          "image": "builtin:book-format"
        },
        {
          "id": "export-confirm",
          "title": "确认导出",
          "text": "已经选好 XLSX，文件在哪里生成？\n点击弹窗底部的「导出」。浏览器会发起下载。可以在浏览器下载记录中按工作簿名称找到文件，然后打开。",
          "image": "builtin:book-confirm"
        },
        {
          "id": "export-sheet",
          "title": "打开工作簿核对",
          "text": "导出的月份、分组和金额对吗？\n打开下载的文件，查看「统计结果」工作表，找到 2026-03。下图按实际导出单元格呈现，先核对收入、支出，再核对合计列。",
          "image": "builtin:book-sheet"
        }
      ],
      "result": "导出工作簿中的月份、金额和报表一致。",
      "related": []
    },
    {
      "categoryId": "export",
      "id": "save",
      "title": "保存报表模板",
      "steps": [
        {
          "id": "save-save",
          "title": "保存当前报表为模板",
          "text": "下个月还要按同样的字段和指标出报表\n先应用当前设置，打开「报表模板」，选择「保存当前报表为模板」。如果系统提示登录，登录后接着保存。",
          "image": "builtin:book-save"
        },
        {
          "id": "save-saveName",
          "title": "填写模板名称",
          "text": "给模板起一个下次能认出的名字\n例如填「月度收支」，再点击弹窗右下按钮完成保存。需要管理已有模板时，打开「报表模板」中的「我的模板」。",
          "image": "builtin:book-saveName"
        }
      ],
      "result": "在「我的模板」里可以找到刚保存的名称。",
      "related": []
    },
    {
      "categoryId": "export",
      "id": "manage",
      "title": "管理报表模板",
      "steps": [
        {
          "id": "manage-managecopy",
          "title": "复制模板",
          "text": "想保留月报，再做另一套口径\n打开「报表模板」中的「我的模板」，点击目标模板旁的「复制」，为副本起一个未使用的名称并保存。",
          "image": "builtin:book-managecopy"
        },
        {
          "id": "manage-manageedit",
          "title": "编辑模板",
          "text": "要改名字，还是替换统计口径？\n点对应模板的「编辑」。只改名称可直接保存；要用当前报表替换配置时，先应用报表设置，再勾「使用当前报表设置」并保存。",
          "image": "builtin:book-manageedit"
        },
        {
          "id": "manage-managedelete",
          "title": "删除模板",
          "text": "某一套报表以后不用了\n在「我的模板」确认名称，再点所在行的「删除」。在确认窗口复核名称后才执行删除。",
          "image": "builtin:book-managedelete"
        }
      ],
      "result": "在「我的模板」中核对操作后的模板名称。",
      "related": []
    },
    {
      "categoryId": "export",
      "id": "reuse",
      "title": "复用报表模板",
      "steps": [
        {
          "id": "reuse-reuse",
          "title": "打开批量复用报表",
          "text": "用已保存的设置处理新文件\n打开「报表模板」，点击「批量复用报表」。可复用到一张或多张工作表。",
          "image": "builtin:book-reuse"
        },
        {
          "id": "reuse-addBook",
          "title": "选择模板和工作簿",
          "text": "选择这次要套用模板的文件\n勾选需要的报表模板，点击「添加工作簿」。当前工作表也在列表里，可以取消勾选。",
          "image": "builtin:book-addBook"
        },
        {
          "id": "reuse-generate",
          "title": "核对字段并生成",
          "text": "新表的字段名可能与原表不同\n逐张检查工作表。显示「待匹配」时点「匹配字段」，选取对应列；核对勾选的工作表和待生成张数，再点「生成报表」。",
          "image": "builtin:book-generate"
        },
        {
          "id": "reuse-getFile",
          "title": "下载复用结果",
          "text": "拿到按模板生成的报表\n在生成结果中找到对应工作表并下载。打开文件，核对月份、笔数和金额。",
          "image": "builtin:book-getFile"
        },
        {
          "id": "reuse-zip",
          "title": "打包下载 ZIP",
          "text": "同时给多家门店生成报表\n生成报表后，单张使用对应行的下载按钮。需要一次取走生成结果时点「下载 ZIP」，解压后按文件名逐份核对。",
          "image": "builtin:book-zip"
        }
      ],
      "result": "打开生成的文件逐份核对工作表、月份与金额。",
      "related": []
    },
    {
      "categoryId": "workflow",
      "id": "monthly",
      "title": "跟做一份月度收支报表",
      "steps": [
        {
          "id": "monthly-import",
          "title": "导入收支流水",
          "text": "用 6 笔流水做一张 3 月收支报表\n下载本页样表，点击「选择文件」导入。示例有 1—3 月的收入与支出，每月各一笔，支出以负数记录。",
          "image": "builtin:book-import"
        },
        {
          "id": "monthly-source",
          "title": "核对数据与范围",
          "text": "确认这 6 笔都参与计算\n核对文件和工作表。此次同时分析收入与支出，保留两类记录。这样 1、2 月的数据才可用于上月比较与本年累计。",
          "image": "builtin:book-source"
        },
        {
          "id": "monthly-flowFields",
          "title": "设置字段和指标",
          "text": "按月分别统计收入和支出\n行字段选日期，列字段选收支类型，数值字段选金额，期间字段选日期。勾选合计、环比差额、累计合计，累计范围选本年累计，点击「应用」。",
          "image": "builtin:book-flowFields"
        },
        {
          "id": "monthly-flowMonth",
          "title": "只展示 3 月",
          "text": "把报表范围缩小到本月\n在「显示期间」里只勾 2026-03，点击「应用」。应显示 6 条参与计算、2 条当前展示。",
          "image": "builtin:book-flowMonth"
        },
        {
          "id": "monthly-detail",
          "title": "核对环比与累计",
          "text": "检查收入增加了多少、累计收了多少\n点击收入行的 300 元环比差额，核对本月 1,500 元、上月 1,200 元。3 月末累计收入为 1,000 + 1,200 + 1,500 = 3,700 元。",
          "image": "builtin:book-detail"
        },
        {
          "id": "monthly-views",
          "title": "切换交叉统计",
          "text": "让收入与支出横向排列\n点「交叉统计」，核对 3 月收入 1,500 元、支出 −500 元，净额 1,000 元。",
          "image": "builtin:book-views"
        },
        {
          "id": "monthly-confirm",
          "title": "导出并核对工作簿",
          "text": "把这张交叉报表交付使用\n点击「导出」，选择「XLSX 工作簿」，再点弹窗右下的「导出」。打开工作表「统计结果」，3 月净额应为 1,000 元，净额环比差额 200 元，本年累计净额 2,500 元。",
          "image": "builtin:book-confirm"
        }
      ],
      "result": "3 月净额 1,000 元，净额环比增加 200 元，本年累计净额 2,500 元。",
      "related": []
    },
    {
      "categoryId": "support",
      "id": "faq",
      "title": "常见问题",
      "steps": [
        {
          "id": "faq-0",
          "title": "为什么切换到交叉统计后，选好的月份变了？",
          "text": "先打开「显示期间」，确认勾选需要的月份，再点击面板右侧「应用」。预览期间切换视图可能放弃本次改动。",
          "image": ""
        },
        {
          "id": "faq-1",
          "title": "只看 3 月，为什么还有 6 条参与计算？",
          "text": "「显示期间」控制展示与导出月份。示例只有 2 笔 3 月流水，但前两个月另外 4 笔仍用于比较和累计。要排除某类业务时，用「数据筛选」。",
          "image": ""
        },
        {
          "id": "faq-2",
          "title": "为什么有效数值个数少于记录条数？",
          "text": "记录条数计算业务记录，有效数值个数只计算可参与数值运算的值。先核对数值字段，再检查空值或不可转换的金额；有效金额 0 也计一个。",
          "image": ""
        },
        {
          "id": "faq-3",
          "title": "为什么算不出同比或增长率？",
          "text": "检查期间字段、数据筛选以及同一分组的参照期。同比需要上年同月的数据；增长率还需要参照期金额不为 0。示例只有 2026 年 1—3 月，无法算出同比。",
          "image": ""
        },
        {
          "id": "faq-4",
          "title": "本年累计为什么和当前月合计不同？",
          "text": "当前月合计只加本月；本年累计从同年 1 月加到当前月。示例 3 月收入是 1,500 元，3 月末累计收入是 3,700 元。",
          "image": ""
        },
        {
          "id": "faq-5",
          "title": "换了新文件，模板提示待匹配怎么办？",
          "text": "打开「匹配字段」，将模板里的字段对应到新工作表的实际列。核对字段含义和金额单位，再生成报表。",
          "image": ""
        },
        {
          "id": "faq-6",
          "title": "为什么金额看上去相同，记录数和单据数却不同？",
          "text": "记录条数逐行计数。同一张单据拆成两行时，记录为两条，按单据编号去重可得到一张。检查去重字段是否选成了金额。",
          "image": ""
        },
        {
          "id": "faq-7",
          "title": "点“补充数据”后，在哪里合并另一个文件？",
          "text": "到清洗页点击工具栏中的「合并表」。选择方式和文件，核对预览，点击「应用」，再点「返回数据统计」并确认数据版本。",
          "image": ""
        },
        {
          "id": "faq-8",
          "title": "导出的月份或金额与预期不同，先查哪里？",
          "text": "先核对顶部的数据版本，再检查数据筛选、已应用的显示期间和当前视图。导出后打开「统计结果」，用同一行、同一指标核对。",
          "image": ""
        }
      ],
      "result": "",
      "related": []
    }
  ]
}
const tourSteps: [keyof typeof targetNames,string,string][] = [
  ['file','选择文件和工作表','在统计页选择工作簿。若已打开文件，核对顶部文件名。跟做示例时使用「月度收支示例.xlsx」。'],
  ['source','确认使用的数据','检查数据版本。示例工作表叫「收支流水」，包含 6 笔记录。'],
  ['fields','设置统计字段','打开「字段设置」。示例按日期分行、收支类型分列，数值为金额，期间为日期。勾选合计、环比差额和累计合计，再点「应用」。'],
  ['period','只展示 3 月','打开「显示期间」，只勾选 2026-03，再点右侧「应用」。1、2 月仍可用于计算环比和本年累计。'],
  ['cross','切换到交叉统计','点击「交叉统计」，按列对照当月收入与支出。可以切回「分组汇总」核对同一笔金额。'],
  ['export','核对明细并导出','点击结果里的金额核对明细。关闭明细后点击「导出」，打开工作簿，核对示例 3 月净额 1,000 元。'],
]
export const statisticsTour: HelpDocument = {schema:1,categories:[{id:'tour',title:'指引步骤'}],articles:tourSteps.map(([target,title,text])=>{
 const item=article('tour','tour-'+target,title,[[title,text]],'')
 item.steps[0].target=target
 return item
})}
