"""基于已验收的整班调班包构建确认规则页，沿用原包的取卡和规则编辑器。"""
import argparse
import base64
import hashlib
import importlib.util
from copy import copy
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
BASE = 'a9ffac18ceb9a989a72cd859f3fc06ed0ef961ff3b96494a6bf3bf35f13a6da4'
ENTRY = 'index-7bade739cd2e.js'
spec = importlib.util.spec_from_file_location('previous_package', Path(__file__).with_name('package-current-rule-actions.py'))
previous = importlib.util.module_from_spec(spec)
spec.loader.exec_module(previous)
once = previous.once


def component():
    """同一 TSX 用于源码构建及原版发行包，编译器沿用项目的 TypeScript。"""
    path = ROOT / 'src/membership/ScheduleSettings.tsx'
    compiler = """
const ts=require('typescript'),fs=require('node:fs');
const output=ts.transpileModule(fs.readFileSync(process.argv[1],'utf8'),{compilerOptions:{
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React
}}).outputText;
process.stdout.write(output);
"""
    code = subprocess.run(['node','-e',compiler,str(path)],cwd=ROOT,check=True,capture_output=True,text=True).stdout
    return 'const jxScheduleUI=(()=>{const exports={};const require=k=>{if(k==="react")return f;throw Error(k)};\n'+code+'\nreturn exports})();\n'


def patch(js):
    js=once(js,'function qy({source:e',component()+'function qy({source:e')
    js=once(js,'function displayRules(adjustmentsOnly=false, actionColumn=false){','function displayRules(adjustmentsOnly=false, actionColumn=false, grouped=false, plan=pe){')
    js=once(js,'const rows=ruleListRows(pe,ue).filter','const rows=ruleListRows(plan,ue).filter')
    js=once(js,'return f.createElement(f.Fragment,null,f.createElement(AttendanceRuleList,{rows,employees:e.employees,disabled:i||se,','const ruleProps={rows,employees:e.employees,disabled:i||se,')
    js=once(js,'describe:row=>rosterDescription(t,e.employees,pe,row)','describe:row=>rosterDescription(t,e.employees,plan,row)')
    js=once(js,'re({slot:row.slot,listRow:row})}}),f.createElement(JxTransfers.TransferRows,{list:pe.transfers','re({slot:row.slot,listRow:row})}};const moveProps={list:plan.transfers')
    js=once(js,'ce(false)}}}));\n}const hoursLayer','''ce(false)}}};
 if(grouped)return jxScheduleUI.scheduleRows(plan,e.employees,rows,ruleProps.describe,
   row=>({copy:()=>ruleProps.copyRule(row),edit:()=>ruleProps.edit(row),remove:()=>ruleProps.deleteRule(row)}),
   move=>({copy:()=>moveProps.copyTransfer(move),edit:()=>moveProps.edit(move),remove:()=>moveProps.remove(move)}));
 return f.createElement(f.Fragment,null,f.createElement(AttendanceRuleList,ruleProps),f.createElement(JxTransfers.TransferRows,moveProps));
}const hoursLayer''')
    start=js.index('l&&(0,U.jsxs)(`section`,{className:`card roster`',js.index('function qy('))
    end=js.index(',p&&(ne||c||hourRow)',start)
    new_card="""l&&f.createElement(f.Fragment,null,f.createElement(jxScheduleUI.ScheduleSettings,{
      rows:p?displayRules(false,true,true):[], plan:pe, month:n, saved:g, active:t.roster?.name||"",
      disabled:i||se, login:p?undefined:h, add:addRule, template:Os, describe:plan=>displayRules(false,true,true,plan),
      apply:async(name,plan)=>{
        const base=plan.groups.find(group=>group.by==="all")?.rules||t.rules;
        const project={...t,rules:{...base,workDates:t.rules.workDates,restDates:t.rules.restDates},roster:{name,plan}};
        for(const person of e.employees)for(const date of ue){
          const issue=Ms(project,person,date).issue;if(issue)throw Error(person.name+" · "+date+" · "+issue)
        }
        await d(project);C(name);y(name);oe("");
      },
      store:async(name,value,expected)=>{
        const next=await ic(m,"attendance",{name,...(value?{value}:{}),expected});_(next);
        if(value){await d({...t,roster:{name,plan:pe}});C(name);y(name)}
      },
      confirmDelete:name=>confirmAttendanceAction("删除已保存的方案「"+name+"」？","删除方案","确认删除")
    }),p&&t.roster&&e.employees.some(person=>ue.some(date=>Ms(t,person,date).issue))&&f.createElement("button",{className:"secondary",onClick:()=>ye(pe,N)},"查看排班异常"),
    ae&&f.createElement("p",{role:"alert"},ae))"""
    js=once(js,js[start:end],new_card)
    for shot in ('roster-group-settings','roster-group-plans'):
        key='"../attendance/help-shots/roster-preview.png":al'
        payload=base64.b64encode((ROOT/'src/attendance/help-shots'/(shot+'.png')).read_bytes()).decode('ascii')
        js=once(js,key,'"../attendance/help-shots/'+shot+'.png":"data:image/png;base64,'+payload+'",'+key)
    for title,shot in [('预览部门和员工','roster-group-settings'),('保存规则并进入核对','roster-group-plans')]:
        start=js.index(title+'`,text:`')
        end=js.index('`,shot:`roster-preview`',start)
        js=js[:end]+js[end:].replace('`,shot:`roster-preview`','`,shot:`'+shot+'`',1)
    # 帮助中的旧操作入口属于确认规则页；编辑器内已有的控件和窗口沿用原版。
    for old,new in [
      ('预览部门和员工`,text:`登录','新增每周规则`,text:`登录'),
      ('点“预览当前排班”，再点“编辑规则”','在“考勤排班设置”点“新增规则”'),
      ('在左侧选择部门，点人员行内的“查看”核对整月班次。','在“可存入方案的规则”核对适用人员和班次。'),
      ('点“编辑规则”，选“全体员工”','点“新增规则”，选“全体员工”'),
      ('规则列表支持单独编辑或撤销每组。','规则列表支持复制、编辑、删除每组调班。'),
      ('在“跨月复用考勤规则”中找到指定日期','在“仅本月生效的安排”中找到指定日期'),
      ('在复用预览点“查看规则”，找到范围和日期相符的那一行','在“仅本月生效的安排”找到范围和日期相符的那一行'),
      ('回到列表核对日期，也可以点人员行的“查看”对照两天的排班。','回到分组清单核对生效日期。'),
    ]:
        js=once(js,old,new)
    i=js.index('保存规则并进入核对`,text:`')+len('保存规则并进入核对`,text:`')
    j=js.index('`,shot:',i)
    return once(js,js[i:j],'点“排班方案”后选择“保存本月规则”，可另存为新方案，或更新正在使用的方案。方案只保存常规班次和每周规则。下个月选择已保存的方案并点“应用到本月”。指定日期排班、临时调班只在所属月份生效。核对无误后点“确认规则，开始核对”。')


def build(base,output):
    if base.resolve()==output.resolve() or hashlib.sha256(base.read_bytes()).hexdigest()!=BASE:
        raise ValueError('请选择已验收的整班调班原包，并指定新的输出路径。')
    css=(ROOT/'src/membership/schedule-settings.css').read_bytes()
    def asset(prefix,data,ext):
        return prefix+'-'+hashlib.sha256(data).hexdigest()[:12]+ext
    with ZipFile(base) as src:
        js=patch(src.read('dist/assets/'+ENTRY).decode()).encode()
        entry,style=asset('index',js,'.js'),asset('schedule-settings',css,'.css')
        html=once(src.read('dist/index.html').decode(),ENTRY,entry)
        html=once(html,'</head>','<link rel="stylesheet" href="./assets/'+style+'">\n</head>')
        output.parent.mkdir(parents=True,exist_ok=True)
        with TemporaryDirectory(dir=output.parent) as tmp:
            staged=Path(tmp)/'package.zip'
            with ZipFile(staged,'w') as dst:
                for item in src.infolist():
                    info=copy(item)
                    if info.filename=='dist/assets/'+ENTRY:
                        info.filename='dist/assets/'+entry
                        dst.writestr(info,js)
                        sheet=copy(item);sheet.filename='dist/assets/'+style
                        dst.writestr(sheet,css)
                    else:
                        dst.writestr(info,html.encode() if item.filename=='dist/index.html' else src.read(item))
            with ZipFile(staged) as archive:
                if archive.testzip():raise ValueError('验收包校验失败。')
            staged.replace(output)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base',type=Path)
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    build(args.base,args.output)
