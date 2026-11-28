"""从验收通过的待核对提示版本生成跨月单次安排验收包。"""
import argparse
import base64
import hashlib
import subprocess
from copy import copy
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
BASE = '9b9377f2eb1f3e9ba1ccffaafe3862969947132b31e3a6883e4d7510a1b141c6'
JS = 'dist/assets/index-5e2d16fc19e4.js'
CSS = 'dist/assets/schedule-settings-96cacc89515b.css'


def once(s, before, after):
    if s.count(before) != 1:
        raise ValueError('验收包与预期基线不符：'+before[:45])
    return s.replace(before,after)


def compile_module(name):
    source = ROOT/'src/membership'/name
    compiler = """const ts=require('typescript'),fs=require('node:fs');
process.stdout.write(ts.transpileModule(fs.readFileSync(process.argv[1],'utf8'),{compilerOptions:{
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React
}}).outputText)"""
    return subprocess.run(['node','-e',compiler,str(source)],cwd=ROOT,check=True,text=True,capture_output=True).stdout


def patch(js):
    start, end = js.index('const jxScheduleUI='),js.index('function qy({source:')
    modules="""const jxSingles=(()=>{const exports={},require=k=>k.endsWith('/roster.ts')?{resolveSchedule:Ms}:JxTransfers;
"""+compile_module('single-arrangements.ts')+"""\nreturn exports})();
const jxScheduleUI=(()=>{const exports={},require=k=>k==='react'?f:jxSingles;
"""+compile_module('ScheduleSettings.tsx')+'\nreturn exports})();\n'
    js=js[:start]+modules+js[end:]
    js=once(js,'function Uy({copying=false,','function Uy({draftDates,copying=false,')
    js=once(js,'f.useState(()=>t.period==="date"&&!fresh?[t.when]:[])','f.useState(()=>draftDates??(t.period==="date"&&!fresh?[t.when]:[]))')
    anchor='rows:p?displayRules(false,true,true):[]'
    js=once(js,anchor,"""workspace:t, employees:e.employees,
      confirmRemove:()=>confirmAttendanceAction('从本次应用清单移除这条安排？','删除本次安排','确认删除'),
      renderEditor:(session,name)=>f.createElement('div',{className:'ar-page roster-overlay'},f.createElement(Uy,{
        copying:session.copy,original:session.original,transferWorkspace:t,plan:session.plan,initial:session.slot,
        draftDates:session.dates.slice(0,1).filter(Boolean),listRow:session.original?undefined:{slot:session.slot,indices:session.indices,scopes:session.scopes},
        employees:e.employees,departments:L,days:ue,base:session.plan.groups.find(g=>g.by==='all')?.rules||t.rules,
        name,canUpdate:false,onSave:session.save,close:session.close})),
      """+anchor)
    old='点“排班方案”后选择“保存本月规则”，可另存为新方案，或更新正在使用的方案。方案只保存常规班次和每周规则。下个月选择已保存的方案并点“应用到本月”。指定日期排班、临时调班只在所属月份生效。核对无误后点“确认规则，开始核对”。'
    articles = [('打开排班方案', '在“考勤排班设置”点“排班方案”。选择“保存本月规则”可另存方案，或更新当前使用的方案。', 'roster-group-plans'), ('保存本月单次安排', '勾选“同时保存本月单次安排”会选中全部指定日期排班和临时调班。逐条取消不需要的安排，再点“保存方案”。', 'roster-save-singles'), ('跨月选日期并应用', '在新月份选择方案，点“应用到本月”。为选中的指定日期排班选择生效日期，为调班选择调出和调入日期。可复制、编辑、删除本次安排，最后点“应用到本月”。', 'roster-apply-singles')]
    anchor='"../attendance/help-shots/roster-preview.png":al'
    for _, _, shot in articles[1:]:
        data = base64.b64encode((ROOT/'src/attendance/help-shots'/(shot+'.png')).read_bytes()).decode()
        js=once(js,anchor,'"../attendance/help-shots/'+shot+'.png":"data:image/png;base64,'+data+'",'+anchor)
    steps=','.join('{title:`'+title+'`,text:`'+text+'`,shot:`'+shot+'`}' for title,text,shot in articles)
    js=once(js,'{title:`保存规则并进入核对`,text:`'+old+'`,shot:`roster-group-plans`}',steps)
    return js


def build(source, destination):
    if hashlib.sha256(source.read_bytes()).hexdigest()!=BASE or source.resolve()==destination.resolve():
        raise ValueError('请选择已验收的待核对提示包，并指定新文件名。')
    with ZipFile(source) as base, TemporaryDirectory(dir=destination.parent) as tmp:
        assets={JS:patch(base.read(JS).decode()).encode(),CSS:(ROOT/'src/membership/schedule-settings.css').read_bytes()}
        html=base.read('dist/index.html').decode()
        names={}
        for path,data in assets.items():
            prefix='index' if path==JS else 'schedule-settings'
            name=prefix+'-'+hashlib.sha256(data).hexdigest()[:12]+Path(path).suffix
            html=once(html,Path(path).name,name)
            names[path]='dist/assets/'+name
        out=Path(tmp)/'acceptance.zip'
        with ZipFile(out,'w') as dst:
            for item in base.infolist():
                info=copy(item)
                info.filename=names.get(item.filename,item.filename)
                data=assets.get(item.filename)
                if data is None:
                    data=html.encode() if item.filename=='dist/index.html' else base.read(item)
                dst.writestr(info,data)
        with ZipFile(out) as check:
            if check.testzip():raise ValueError('验收包完整性检查失败。')
        out.replace(destination)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('destination',type=Path)
    args=parser.parse_args()
    build(args.source,args.destination)
