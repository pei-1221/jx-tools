import { scenarioArticles } from './scenario-content.ts'
export type HelpStep = { title: string; text: string; shot: string }
export type HelpArticle = { id: string; chapter: number; title: string; steps: HelpStep[]; result: string; related: string[] }
export const helpChapters = ["导入文件", "确认规则", "看懂结果", "核对异常", "人工登记", "批量处理", "核对与导出", "保存与恢复", "考勤场景示例"]
export const helpArticles: HelpArticle[] = [
  {
    "id": "import",
    "chapter": 0,
    "title": "如何导入考勤文件？",
    "steps": [
      {
        "title": "选择文件",
        "text": "进入考勤工具，点击“选择文件”，选择打卡机导出的 XLSX、XLS 或 CSV。等待读取结束，不要重复点击。",
        "shot": "entry"
      },
      {
        "title": "选择工作表",
        "text": "有多张表时选择考勤记录所在的工作表。切换后重新核对识别结果。",
        "shot": "sheet"
      },
      {
        "title": "确认年月",
        "text": "选择原文件对应的年份和月份。例如2026年10月记录应选择2026年10月，不是电脑当前月份。",
        "shot": "month"
      },
      {
        "title": "检查识别结果",
        "text": "检查员工人数、部门和打卡条数；选一位员工抽查月初、月中、月末。需要对照原表时打开“查看完整原表”。",
        "shot": "import-preview"
      },
      {
        "title": "进入规则设置",
        "text": "读取问题处理完毕后，点击“下一步：确认规则”。按钮不可用时先处理上方问题。",
        "shot": "import-next"
      }
    ],
    "result": "月份、员工范围和抽查时间均与原表一致。",
    "related": [
      "formats",
      "mapping",
      "rules"
    ]
  },
  {
    "id": "formats",
    "chapter": 0,
    "title": "支持哪些文件和表格结构？",
    "steps": [
      {
        "title": "区分原始表和备份",
        "text": "原始考勤文件支持 XLSX、XLS、CSV；JX项目备份通过“恢复项目”打开，不能当作原始表导入。",
        "shot": "entry"
      },
      {
        "title": "核对结构",
        "text": "员工区块月表按员工块和日号读取；通用表需要对应字段。每日上下班表分别对应上班与下班列，不要将金额、备注等列当作打卡时间。",
        "shot": "sheet"
      }
    ],
    "result": "系统读取的是实际打卡记录；不把手工汇总的出勤总天数当成卡点。",
    "related": [
      "mapping",
      "import-errors",
      "restore"
    ]
  },
  {
    "id": "mapping",
    "chapter": 0,
    "title": "如何对应字段并查看完整原表？",
    "steps": [
      {
        "title": "选择结构与列",
        "text": "在导入识别界面按原表结构选择员工、日期和打卡时间字段；每日上下班结构分别选择上班、下班列。",
        "shot": "mapping"
      },
      {
        "title": "检查日期来源",
        "text": "时间字段含完整日期时，使用页面对应选项；只有日号的区块月表必须正确选择年月。",
        "shot": "month"
      },
      {
        "title": "对照原表",
        "text": "打开“查看完整原表”，核对选中列和预览记录。发现选错列先修正映射，再检查识别数量。",
        "shot": "import-preview"
      }
    ],
    "result": "员工与卡点对应正确，日期没有错到其他月份。",
    "related": [
      "import",
      "formats",
      "import-errors"
    ]
  },
  {
    "id": "import-errors",
    "chapter": 0,
    "title": "文件打不开、空表或读取错误怎么办？",
    "steps": [
      {
        "title": "检查原文件",
        "text": "先在Excel或WPS打开原文件，检查是否空表、格式不符或内容损坏；不要仅修改扩展名。保留原文件副本。",
        "shot": "entry"
      },
      {
        "title": "定位读取问题",
        "text": "查看识别界面的具体问题，检查工作表、年月、字段映射及原始单元格。先处理读取错误，再进入规则。",
        "shot": "import-preview"
      },
      {
        "title": "重新导入并复核",
        "text": "修正文件后重新选择文件，复查人数和日期；更换文件前先备份需要保留的项目。重复打卡不会在导入时被自动删除。",
        "shot": "entry"
      }
    ],
    "result": "读取问题已处理；未知错误保留脱敏的提示与复现步骤供反馈。",
    "related": [
      "mapping",
      "backup"
    ]
  },
  {
    "id": "rules",
    "chapter": 1,
    "title": "两次打卡与四次打卡怎么设置？",
    "steps": [
      {
        "title": "选择打卡方式",
        "text": "全天上下班各一次选“两次打卡”；上午、下午分别上下班选四次打卡。按实际制度选择。",
        "shot": "rules-mode"
      },
      {
        "title": "填写规定班次",
        "text": "填写规定的上班、下班时间。这里是共同规则，不是某位员工某一天的实际卡点。四次打卡分别填上午、下午班次。",
        "shot": "rules-shifts"
      },
      {
        "title": "检查摘要",
        "text": "确认每天工时、本月工作日与休息日天数，再点击“确认规则，开始核对”。",
        "shot": "rules-summary"
      }
    ],
    "result": "班次和日工时与实际制度一致。",
    "related": [
      "lunch",
      "calendar",
      "windows"
    ]
  },
  {
    "id": "lunch",
    "chapter": 1,
    "title": "午休、13:00与14:00会影响什么？",
    "steps": [
      {
        "title": "设置午休",
        "text": "两次打卡且午休不计工时时，开启午休设置并填开始、结束；四次打卡按上午、下午班次间隔划分。",
        "shot": "rules-lunch"
      },
      {
        "title": "区分规则与登记",
        "text": "规则下午13:00开始而改成14:00，会改变有效工作时段和应出勤时长；仅某员工下午请假或休息，应登记该员工实际时段，不随意改全员规则。",
        "shot": "rules-shifts"
      },
      {
        "title": "按真实时段填写",
        "text": "例如规则13:00—18:00工作，实际13:00起休息却只登记14:00—18:00，13:00—14:00仍需依据核对。午休与工作重叠部分以规则计算。",
        "shot": "records-time"
      }
    ],
    "result": "规则摘要与实际安排一致，登记没有漏掉需要处理的时段。",
    "related": [
      "rules",
      "rest",
      "half-day"
    ]
  },
  {
    "id": "calendar",
    "chapter": 1,
    "title": "工作日、周末和调班日期怎么设置？",
    "steps": [
      {
        "title": "选择每周工作日",
        "text": "在每周工作日区域点击星期切换。蓝色为工作日，白色为休息日。",
        "shot": "rules-week"
      },
      {
        "title": "调整具体日期",
        "text": "展开“调整具体日期”，按实际安排切换工作或休息。具体日期设置优先于每周规则，不要假定系统自动填好法定节假日。",
        "shot": "rules-calendar"
      },
      {
        "title": "核对影响范围",
        "text": "有人员排班规则时，在“查看规则”选择人员和日期，在“当天安排”里选“排休”。全天没有班次，当天应出勤为0。原来有班、事后核实休息时，到对应员工的逐日详情登记排休，保留原应出勤。",
        "shot": "rules-summary"
      }
    ],
    "result": "应出勤天数与该员工当天生效的排班一致。",
    "related": [
      "roster",
      "rest-work",
      "rules",
      "days"
    ]
  },
  {
    "id": "roster",
    "title": "周一 08:00、其余工作日 09:00 怎么设置？排班冲突怎么改？",
    "result": "检查员工每天的上班、下班时间和生效规则，再核对打卡记录。",
    "chapter": 1,
    "steps": [
      {
        "title": "新增每周规则",
        "text": "登录已开放规则复用的版本。在确认规则页设置常规上班 09:00，在“考勤排班设置”点“新增规则”。安排方式选“每周重复”，重复日期选周一，当天安排选“调整班次”。上班填 08:00，下班留空，点“保存并预览”。在“可存入方案的规则”核对适用人员和班次。",
        "shot": "roster-group-settings"
      },
      {
        "title": "定位并修改",
        "text": "“仅指定日期”可覆盖某个周一。同一层按员工、部门、全体匹配。如果同级时间冲突，点“定位并修改”，选择采用的安排或直接调整时间，再点“保存并预览”。有多条异常时先点“查看异常”。",
        "shot": "roster-resolve"
      },
      {
        "title": "指定日期全员提前下班",
        "text": "点“新增规则”，选“全体员工”和“仅指定日期”。选好日期，将“当天安排”改为“调整班次”，下班填 11:00，点“＋ 添加时段”。设 09:00–11:00 上班、11:00–18:00 排休。核对下班取卡终点，再点“保存并预览”查看每人的上班、排休和应出勤工时。在「查看规则」点「增加」，选择人员，将「安排方式」设为「临时调班」。每组填写调出和调入日期，选择整班或指定时间。可在组内添加时段，或点「＋ 添加调班」增加其他日期组。完成的组可展开编辑，全部填写后一次保存并预览。规则列表支持复制、编辑、删除每组调班。",
        "shot": "roster-date-slots"
      },
      {
        "title": "从人工核对返回确认规则",
        "text": "在人工核对顶部点“② 确认规则”。在“仅本月生效的安排”中找到指定日期，点该行的“编辑”可修改时段和下班取卡范围。调整常规午休后，再点“确认规则，开始核对”，本月特殊排班随项目保留。",
        "shot": "roster-return-date"
      },
      {
        "title": "改正设错的日期",
        "text": "在“仅本月生效的安排”找到范围和日期相符的那一行，点右侧“编辑”。只改“指定日期”，点“保存并预览”。上班、休息和取卡时段一起移到新日期。回到分组清单核对生效日期。",
        "shot": "roster-edit-row"
      },
      {
        "title": "目标日期已有规则",
        "text": "同一范围在新日期已有安排时，先对照两条规则。“返回编辑”可继续改刚才的草稿。“保留两天原安排”放弃这次修改。“采用移入安排”会替换目标日期的安排，原日期重新按其余规则排班。",
        "shot": "roster-edit-collision"
      },
      {
        "title": "打开排班方案",
        "text": "在“考勤排班设置”点“排班方案”。选择“保存本月规则”可另存方案，或更新当前使用的方案。",
        "shot": "roster-group-plans"
      },
      {
        "title": "保存本月单次安排",
        "text": "勾选“同时保存本月单次安排”会选中全部指定日期排班和临时调班。逐条取消不需要的安排，再点“保存方案”。游客可从“保存本月规则”填写方案名称，点“保存方案”后登录。登录成功后会继续当前项目，并将方案存入当前账号的本机工作区。",
        "shot": "roster-save-singles"
      },
      {
        "title": "跨月选日期并应用",
        "text": "在新月份选择方案，点“应用到本月”。为选中的指定日期排班选择生效日期，为调班选择调出和调入日期。可复制、编辑、删除本次安排，最后点“应用到本月”。",
        "shot": "roster-apply-singles"
      }
    ],
    "related": [
      "calendar",
      "rules",
      "rest-work"
    ]
  },
  {
    "id": "windows",
    "chapter": 1,
    "title": "取卡窗口、宽限与多次打卡怎么设置？",
    "steps": [
      {
        "title": "展开取卡设置",
        "text": "检查各节点允许取卡的范围；上班取窗口内最早卡，下班取窗口内最晚卡。四次打卡还要核对中午窗口和最小间隔。",
        "shot": "rules-window"
      },
      {
        "title": "检查宽限",
        "text": "展开迟到与早退设置，核对宽限分钟和计时方式。宽限不能用来虚构缺失卡点。",
        "shot": "rules-tolerance"
      },
      {
        "title": "查看具体未采用原因",
        "text": "计算后到员工逐日详情展开“查看原因”，对照时间窗口、重复候选或人工选择情况。不要仅凭“未采用”删除原卡。",
        "shot": "unused"
      }
    ],
    "result": "取卡规则与实际制度一致，无法配对仍保留待核对。",
    "related": [
      "unused",
      "select-punch",
      "missing"
    ]
  },
  {
    "id": "reports",
    "chapter": 2,
    "title": "三张报表分别怎么看？",
    "steps": [
      {
        "title": "查看月度状态",
        "text": "“月度考勤明细”按日期查看正常、休息、假期和待核对标记；底部图例解释符号。",
        "shot": "review-tabs"
      },
      {
        "title": "查看天数",
        "text": "切到“天数统计”，查看半天分类与月度合计；点击“展开明细”和“计算说明”了解下级指标。",
        "shot": "days"
      },
      {
        "title": "查看工时",
        "text": "切到“工时表”，查看真实计时时长和说明；“查看明细”可核对逐日依据。",
        "shot": "hours"
      }
    ],
    "result": "同一员工的日期状态、天数分类与工时依据能够对应。",
    "related": [
      "days",
      "hours",
      "filter"
    ]
  },
  {
    "id": "days",
    "chapter": 2,
    "title": "半天、待确认和待核对有什么区别？",
    "steps": [
      {
        "title": "查看计算说明",
        "text": "在“天数统计”点“计算说明”。用出勤天数、休假合计天数、休息天数、登记旷工天数和待确认天数核对本月自然日。休息天数包含日历休息和单位排休。应出勤天数单独对照。",
        "shot": "days-help"
      },
      {
        "title": "理解半天",
        "text": "每半天计0.5天；四次打卡分上午下午，两次打卡按午休前后划分，无午休时按班次中点。部分或混合覆盖无法明确归类时保留待确认。",
        "shot": "days-help"
      },
      {
        "title": "核对两类待处理值",
        "text": "待确认是尚未明确归类的天数；待核对按问题日期统计，可能与已归类日期重叠。两者不能相加作为缺勤。",
        "shot": "days"
      }
    ],
    "result": "一级合计不重复叠加二级明细；迟到早退次数、待核对天数不加进自然日合计。",
    "related": [
      "half-day",
      "hours",
      "missing"
    ]
  },
  {
    "id": "filter",
    "chapter": 2,
    "title": "筛选、合计、展开明细和符号如何使用？",
    "steps": [
      {
        "title": "筛选员工",
        "text": "用姓名、工号、部门与状态筛选定位。底部“当前筛选合计”包含分页之外的符合条件员工。",
        "shot": "review-filter"
      },
      {
        "title": "展开明细",
        "text": "点击“展开明细”查看分类，一级合计已包含下级；不要把父项与子项再加一次。",
        "shot": "hours-options"
      },
      {
        "title": "调整显示符号",
        "text": "底部“符号设置”只改变显示符号，不改变计算结果。导出仍为本月全部员工，不随筛选缩小。",
        "shot": "legend"
      }
    ],
    "result": "明确当前查看范围与实际导出范围。",
    "related": [
      "reports",
      "export"
    ]
  },
  {
    "id": "missing",
    "chapter": 3,
    "title": "缺卡或工作日完全没有打卡怎么办？",
    "steps": [
      {
        "title": "定位员工日期",
        "text": "点击“开始核对”或“查看员工逐日明细”，选择左侧具体日期，查看原始卡点。",
        "shot": "detail-date"
      },
      {
        "title": "按事实处理",
        "text": "确实漏打一次卡且时间已核实，登记补卡；请假、休息或外出则选择对应类型。不能确认时保留待核对。",
        "shot": "records-type"
      },
      {
        "title": "复查结果",
        "text": "保存后检查当天结果及剩余问题。缺卡不自动认定旷工，不用补一个标准时间来填满工时。",
        "shot": "detail-result"
      }
    ],
    "result": "仅补充已核实事实，缺卡不同时直接推断早退。",
    "related": [
      "punch",
      "rest",
      "leave",
      "absence"
    ]
  },
  {
    "id": "unused",
    "chapter": 3,
    "title": "已有打卡为什么没有采用？",
    "steps": [
      {
        "title": "展开原因",
        "text": "在员工逐日详情右侧原始打卡区域点击“查看原因”，逐条看未采用的具体原因。",
        "shot": "unused"
      },
      {
        "title": "对照实际规则",
        "text": "检查是否在取卡窗口外、是否有同节点候选、是否被人工选卡替代，以及休息日是否已确认出勤。保留原始记录。",
        "shot": "detail-nodes"
      },
      {
        "title": "选择处理方式",
        "text": "原卡真实且应采用，点节点旁“修改”；原卡本身错误再“修正源数据”；真实缺失才补卡。",
        "shot": "detail-nodes"
      }
    ],
    "result": "采用与未采用都能找到依据，不重复补录已有卡。",
    "related": [
      "select-punch",
      "windows",
      "rest-work"
    ]
  },
  {
    "id": "select-punch",
    "chapter": 3,
    "title": "如何修改当天采用的卡点？",
    "steps": [
      {
        "title": "打开节点修改",
        "text": "确认员工和日期，在上班或下班节点旁点击“修改”。",
        "shot": "detail-nodes"
      },
      {
        "title": "选择真实记录",
        "text": "从当天候选卡中选择应采用的时间，填写核实依据。休息日提示无需出勤时，先核实并确认出勤范围。",
        "shot": "select-punch"
      },
      {
        "title": "保存并复核",
        "text": "点击“保存并重新计算”，检查采用节点和当天工时；需要恢复规则自动选择时使用弹窗的“恢复自动取卡”。",
        "shot": "select-punch"
      }
    ],
    "result": "原始记录仍保留，只改变当天采用的卡点。",
    "related": [
      "rest-work",
      "half-day",
      "unused"
    ]
  },
  {
    "id": "rest-work",
    "chapter": 3,
    "title": "休息日有打卡，确实上班了怎么办？",
    "steps": [
      {
        "title": "核实日期与打卡",
        "text": "逐日详情查看该休息日原卡。休息日有卡不等于已确认出勤，也不自动认定加班。",
        "shot": "detail-date"
      },
      {
        "title": "登记确认出勤",
        "text": "点“补充记录”，选择“确认出勤”，填开始、结束时间和依据。工作日已按规则计算，无需重复确认出勤。",
        "shot": "attendance-confirmation"
      },
      {
        "title": "预览保存再核对",
        "text": "预览并保存后按已有卡取卡；如果仍缺卡或卡未采用，再处理相应原因。确认出勤不生成补卡，不自动补满工时。",
        "shot": "attendance-confirmation"
      }
    ],
    "result": "确认排休日实际出勤后，当天仍按原排班核算应出勤，实际出勤和认可工时按核实结果统计。",
    "related": [
      "select-punch",
      "punch",
      "overtime",
      "hours"
    ]
  },
  {
    "id": "half-day",
    "chapter": 3,
    "title": "11点下班、下午休息半天怎么处理？",
    "steps": [
      {
        "title": "登记公司排休时段",
        "text": "例如规则09:00—18:00、午休12:00—13:00，公司安排下午休息，在“补充记录”选“排休”，填13:00—18:00。若通知从11:00起即允许离岗，改填11:00—18:00，按本人班次填写。若仅从13:00起休息，11:00—12:00仍需核实。",
        "shot": "records-time"
      },
      {
        "title": "核对上午真实下班卡",
        "text": "上午允许11:00下班，且已有11:00的卡时，在对应节点“修改”并采用真实卡点；不要补造12:00的卡。",
        "shot": "select-punch"
      },
      {
        "title": "检查天数与工时",
        "text": "在半天已明确归类的前提下，上午可计出勤0.5天；工时仍按规则内采用卡点的真实时长，不能因为0.5天就补成半个日工时。",
        "shot": "detail-result"
      }
    ],
    "result": "下午排休登记和上午选卡分别处理；待核对未消失时查看具体剩余原因。",
    "related": [
      "rest",
      "days",
      "select-punch"
    ]
  },
  {
    "id": "records",
    "chapter": 4,
    "title": "单条人工登记怎么操作？",
    "steps": [
      {
        "title": "确认对象",
        "text": "进入员工逐日详情，先核对姓名、工号和日期，再点“补充记录”。",
        "shot": "detail-date"
      },
      {
        "title": "选类型与时间",
        "text": "按实际情况选类型；补卡填一个时点，其他类型按页面填写起止范围；类型旁“使用说明”可查看场景。",
        "shot": "records-type"
      },
      {
        "title": "预览调整",
        "text": "填写核实依据，点“预览调整”，检查员工、日期、类型、时间和预计变化。",
        "shot": "records-preview"
      },
      {
        "title": "确认保存",
        "text": "确认后点击“确认保存并更新考勤”，等待成功提示，再检查当天和月度结果；失败时保留输入并按提示处理。",
        "shot": "records-save"
      }
    ],
    "result": "预览不是保存，必须见到保存成功结果。",
    "related": [
      "punch",
      "rest",
      "leave",
      "business",
      "absence",
      "overtime"
    ]
  },
  {
    "id": "punch",
    "chapter": 4,
    "title": "补卡与确认出勤有什么区别？",
    "steps": [
      {
        "title": "已有真实卡",
        "text": "休息日确实出勤且有卡，用“确认出勤”；卡已存在却没采用，修改采用卡点。",
        "shot": "records-type"
      },
      {
        "title": "确实漏卡",
        "text": "选择“补卡”，填写核实后的实际时间和依据；单条填写一个时点，批量模板开始和结束填同一时间。",
        "shot": "punch-time"
      },
      {
        "title": "复核取卡",
        "text": "预览保存后确认补卡是否进入有效窗口。补卡并不保证自动成为采用节点。",
        "shot": "detail-result"
      }
    ],
    "result": "不把确认出勤当作补满工时，也不重复补已有原卡。",
    "related": [
      "rest-work",
      "select-punch",
      "bulk"
    ]
  },
  {
    "id": "rest",
    "chapter": 4,
    "title": "公司排休与个人调休怎么区分？",
    "steps": [
      {
        "title": "按休息原因选类型",
        "text": "公司安排休息选“排休”，个人使用已批准的调休额度选“调休”。",
        "shot": "records-time"
      },
      {
        "title": "核对排班，再填时段",
        "text": "原排班已经全天休息且没有打卡，无需再登记。原排班有工作、公司临时安排休息时，在“补充记录”填班次内实际排休的起止时间和依据。",
        "shot": "records-time"
      },
      {
        "title": "查看归类",
        "text": "按规则全天排休，当日应出勤和排休工时均为0。原工作时段补登排休，保留原应出勤，“排休工时(h)”统计与原工作时段重叠的时长，扣除午休。个人调休列在休假明细中。",
        "shot": "hours"
      }
    ],
    "result": "排休能追溯到公司的安排，调休能追溯到个人获批的时段。",
    "related": [
      "leave",
      "half-day",
      "days"
    ]
  },
  {
    "id": "leave",
    "chapter": 4,
    "title": "事假、年假、病假等分别怎么登记？",
    "steps": [
      {
        "title": "选择实际假别",
        "text": "个人事务或已批准但未细分假别的休假选“事假”。年假、调休、病假按批准的假别选择。选“其他假”时，在原因中写明具体假别。",
        "shot": "leave-record"
      },
      {
        "title": "填批准时段",
        "text": "按实际批准起止时间填写；09:00—18:00只是示例，实际以本人的班次和批准范围为准。午休不重复计入有效假期工时。",
        "shot": "leave-record"
      },
      {
        "title": "核对明细与合计",
        "text": "预览保存后展开天数和工时的休假明细。事假已包含在休假合计中。旧记录已归入事假的，可在“当天补充记录”点“查看来源原文”核对原名称。",
        "shot": "days"
      }
    ],
    "result": "假别与批准事实一致，时间没有漏填或超出实际范围。",
    "related": [
      "records",
      "lunch",
      "days"
    ]
  },
  {
    "id": "business",
    "chapter": 4,
    "title": "因公外出与私人外出怎么处理？",
    "steps": [
      {
        "title": "区分原因",
        "text": "因工作外出选择“因公外出”；个人事务按已批准的实际假别登记，不用因公外出代替请假。",
        "shot": "business-record"
      },
      {
        "title": "填写时段",
        "text": "填实际核实的外出开始、结束和依据，先预览再保存。",
        "shot": "business-record"
      },
      {
        "title": "检查认可工时",
        "text": "有效外出工时与打卡重叠不重复计时；认可工时包含打卡记录工时和因公外出。展开明细查看工作日与休息日分类。",
        "shot": "hours"
      }
    ],
    "result": "外出有依据，工时没有与打卡重复计算。",
    "related": [
      "hours",
      "leave",
      "records"
    ]
  },
  {
    "id": "absence",
    "chapter": 4,
    "title": "什么时候登记旷工？",
    "steps": [
      {
        "title": "先核实事实",
        "text": "缺卡或工作日无卡不直接认定旷工。只有人工核实属于无故未出勤，才选择“旷工”。",
        "shot": "absence-record"
      },
      {
        "title": "填写范围和依据",
        "text": "登记实际确认的起止时间及原因，预览后保存。尚不能确定的部分继续保留待核对。",
        "shot": "absence-record"
      }
    ],
    "result": "登记旷工有核实依据，不以应出勤减认可工时直接倒算。",
    "related": [
      "missing",
      "records",
      "hours"
    ]
  },
  {
    "id": "overtime",
    "chapter": 4,
    "title": "迟到、早退和加班怎么统计？",
    "steps": [
      {
        "title": "核对迟到早退",
        "text": "迟到先扣除规定到岗至实际到岗之间与已批准假期重叠的应出勤时间，再按宽限规则计算。缺卡时先核对卡点。天数表看次数，工时表看时长。",
        "shot": "rules-tolerance"
      },
      {
        "title": "登记有据加班",
        "text": "选择“加班”，填实际登记范围和依据。加班按有起止打卡依据的时长核算；休息日出勤不会自动变成加班。",
        "shot": "overtime-record"
      },
      {
        "title": "避免重复加总",
        "text": "迟到、早退、加班单独展示，不加入一级分类合计，也不要再叠加到已经包含的认可工时上。",
        "shot": "hours"
      }
    ],
    "result": "异常指标与分类合计分开阅读。",
    "related": [
      "rest-work",
      "hours",
      "windows"
    ]
  },
  {
    "id": "bulk",
    "chapter": 5,
    "title": "如何填写批量补充模板？",
    "steps": [
      {
        "title": "下载模板",
        "text": "打开“批量处理”，点“导出异常与补充模板”；打开后在“补充模板”填写，另两张表供核对和查看示范。",
        "shot": "bulk-toolbar"
      },
      {
        "title": "填写身份与日期",
        "text": "先看左侧蓝色表头下的工号、姓名、日期、当天问题及原始打卡，再到右侧浅黄色区域选类型、填时间和依据。",
        "shot": "bulk-toolbar"
      },
      {
        "title": "填写起止时间",
        "text": "开始、结束时间必填；补卡两者填同一时点，其他类型结束晚于开始。确认出勤也要填范围。排休填写班次内公司安排休息的时段。",
        "shot": "bulk-toolbar"
      },
      {
        "title": "导入预览",
        "text": "保存Excel后点“导入批量补充”，核对识别后的类型。旧模板中未细分的假别统一归入事假，可勾选“查看导入原文”对照。旧称“确认休息”识别为“排休”。确认保存后，记录才会进入考勤。",
        "shot": "bulk-toolbar"
      }
    ],
    "result": "身份、类型、时间和原因完整，实际记录与示范数据分开。",
    "related": [
      "bulk-errors",
      "records"
    ]
  },
  {
    "id": "bulk-errors",
    "chapter": 5,
    "title": "批量导入报错、重复或冲突怎么办？",
    "steps": [
      {
        "title": "看数量和行号",
        "text": "检查通过、重复、错误、空白跳过数量；根据Excel行号和错误明细定位记录。",
        "shot": "bulk-preview"
      },
      {
        "title": "修改错误",
        "text": "重叠或冲突先核对是否重复登记、时间或类型不符。下载错误修正模板，修正后重新导入。规则或数据变更后重新校验。",
        "shot": "bulk-preview"
      },
      {
        "title": "明确保存范围",
        "text": "有错误时默认整批不保存；仅在明确核实后选择“仅保存通过项”。重复记录不会再新增。",
        "shot": "bulk-save"
      },
      {
        "title": "保存后复核",
        "text": "确认批量保存成功后，检查对应日期和月度结果，不能把校验通过当成保存完成。",
        "shot": "bulk-save"
      }
    ],
    "result": "保存范围明确，错误行没有被静默导入。",
    "related": [
      "bulk",
      "records",
      "missing"
    ]
  },
  {
    "id": "hours",
    "chapter": 6,
    "title": "应出勤与认可工时不一致怎么查？",
    "steps": [
      {
        "title": "查看说明",
        "text": "应出勤工时按每天的生效班次累计；查看应出勤后面的“说明”，按原因到逐日明细核对。",
        "shot": "hours"
      },
      {
        "title": "展开组成",
        "text": "认可工时=打卡记录工时+因公外出工时；打卡与外出各自包含工作日/休息日明细。各级只与直接下级核对，不能跨级重复加。",
        "shot": "hours-options"
      },
      {
        "title": "核对月度差额",
        "text": "将认可工时、休假合计、排休工时、登记旷工和未确认这五列相加，与应出勤工时对照。休息日出勤会增加实际工时，工作日迟到早退会减少实际工时，可在“说明”列分项核对。",
        "shot": "hours-help"
      },
      {
        "title": "保留真实计时",
        "text": "应出勤176h而认可184h可能来自休息日有效出勤8h；要看逐日依据，不能为凑176h修改真实打卡。显示小数舍入差异与真实缺失分开处理。",
        "shot": "detail-result"
      }
    ],
    "result": "差额有依据，天数×日工时不强行等于真实工时。",
    "related": [
      "days",
      "rest-work",
      "business",
      "overtime"
    ]
  },
  {
    "id": "export",
    "chapter": 6,
    "title": "如何预览、导出并复核报表？",
    "steps": [
      {
        "title": "打开预览",
        "text": "点“预览报表”，依次检查月度考勤明细、天数统计和工时表。",
        "shot": "export-open"
      },
      {
        "title": "确认范围与状态",
        "text": "核对月份、员工数和待核对人日。筛选只影响当前查看，导出包含本月全部员工；未完成核对时保留核对稿标记。",
        "shot": "export-summary"
      },
      {
        "title": "下载文件",
        "text": "检查名称，点击“下载 XLSX”，等待生成后从浏览器下载列表打开。",
        "shot": "export-download"
      },
      {
        "title": "在Excel或WPS复核",
        "text": "检查使用说明表、三个报表及最后的汇总说明列。说明零值项目不展开；发现差异回到逐日依据核对。",
        "shot": "export-tabs"
      }
    ],
    "result": "文件可正常打开，月份、员工范围、待核对状态和汇总一致。",
    "related": [
      "hours",
      "filter",
      "backup"
    ]
  },
  {
    "id": "backup",
    "chapter": 7,
    "title": "怎么保存进度、备份并换电脑？",
    "steps": [
      {
        "title": "先检查保存状态",
        "text": "查看页面保存提示。刷新或关闭前确认已保存；保存失败先保留页面和原文件，不清理浏览器数据。",
        "shot": "file-strip"
      },
      {
        "title": "导出项目备份",
        "text": "通过项目备份入口导出当前项目，核对备份生成成功；原始Excel与导出的报表不能替代可继续编辑的项目备份。",
        "shot": "backup"
      },
      {
        "title": "在新设备恢复",
        "text": "把备份带到新设备，打开“恢复项目”，点击“从备份文件恢复”选择项目包；恢复后检查员工、规则、补充记录和结果。",
        "shot": "restore"
      }
    ],
    "result": "原设备保留到新设备恢复核对成功；清理浏览器可能丢失本机项目。",
    "related": [
      "restore",
      "export"
    ]
  },
  {
    "id": "restore",
    "chapter": 7,
    "title": "恢复项目失败或保存失败怎么办？",
    "steps": [
      {
        "title": "区分文件用途",
        "text": "原始XLSX/XLS/CSV走“选择文件”；项目备份从“恢复项目”里的“从备份文件恢复”打开。本机保留的项目按文件名、月份核对后，点对应的“恢复此项目”。",
        "shot": "restore"
      },
      {
        "title": "按提示排查",
        "text": "加密备份输入正确密码；版本不兼容按提示处理。恢复失败先保留原备份，不能改扩展名或反复覆盖原项目。",
        "shot": "restore"
      },
      {
        "title": "保留可恢复副本",
        "text": "存储失败时保留页面和原始文件，尝试可用的备份入口；不要先清空浏览器缓存。反馈时仅提供脱敏错误、操作步骤与版本，不发送原始员工信息。",
        "shot": "backup"
      }
    ],
    "result": "恢复完成后人工检查，再结束旧设备操作。",
    "related": [
      "backup",
      "import-errors"
    ]
  },
  ...scenarioArticles
]
/** 按查询文本查找匹配的帮助问题。 */
export function searchHelp(query: string) { const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean); return helpArticles.filter(/* 当前文章须匹配所有检索词，章节、结果说明、操作步骤都可检索。 */ a=>words.every(/* 检查每项是否满足“检查是否包含指定值”的记录。 */ word=>[a.title,helpChapters[a.chapter],a.result,...a.steps.map(/* 转换 steps 中的每一项，合并 s.title+" " 和 文本。 */ s=>s.title+" "+s.text)].join(" ").toLocaleLowerCase().includes(word))) }
