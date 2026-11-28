"""在已确认的列宽验收包中更新“当前考勤规则”的操作列。"""
import argparse
import hashlib
import subprocess
from pathlib import Path
from zipfile import ZipFile
from copy import copy

BASE_SHA256 = 'ddbed195a566a7c5109c38dd5dce28b3940168a6ec575726c5a9866c0aa97b56'
ENTRY = 'index-a4cef6a8e521.js'


def once(text, before, after):
    """更新指定版本的唯一接入位置，以免误改其他页面。"""
    if text.count(before) != 1:
        raise ValueError('验收包入口不匹配：' + before[:60])
    return text.replace(before, after)


def update(js):
    """沿用原包的规则编辑、分段排班、保存及撤销流水线。"""
    edits = [
        ('function displayRules(adjustmentsOnly=false)', 'function displayRules(adjustmentsOnly=false, actionColumn=false)'),
        ('title:N,close:u,children:[displayRules()', 'title:N,close:u,children:[displayRules(false,true)'),
        ('function AttendanceRuleList({ rows, employees, describe, preview, edit, remove, disabled })',
         'function AttendanceRuleList({ rows, employees, describe, preview, edit, remove, disabled, copyRule, deleteRule })'),
        ('{ className: "rule-ops" },\n                    React.createElement("button"',
         '{ className: copyRule ? "rule-ops current-rule-actions" : "rule-ops" },\n                    copyRule ? React.createElement("button",{type:"button",className:"text",disabled,onClick:()=>copyRule(row)},"复制") : React.createElement("button"'),
        ("issue ? '定位并修改' : '编辑'),\n                    remove &&",
         """issue && !copyRule ? '定位并修改' : '编辑'),
                    deleteRule && React.createElement("button",{type:"button",className:"text",disabled,onClick:()=>deleteRule(row)},"删除"),
                    remove &&"""),
        ('edit:row=>{j(void 0);re({slot:row.slot,listRow:row})}})',
         '''copyRule:actionColumn ? row=>{j(void 0);re({copying:true,slot:row.slot,listRow:row})} : undefined,
 deleteRule:actionColumn ? async row=>{
   if(le.current)return;
   le.current=true;ce(true);
   try{
     if(!await confirmAttendanceAction("确认删除这条规则？","删除规则","确认删除"))return;
     const key=row.slot.period==="regular"?"groups":"adjustments";
     const indices=new Set(row.indices);
     await we({...pe,[key]:pe[key].filter((_,index)=>!indices.has(index))},"once","");
   }catch(error){await confirmAttendanceAction(error.message,"删除未完成","关闭")}
   finally{le.current=false;ce(false)}
 } : undefined,
 edit:row=>{j(void 0);re({slot:row.slot,listRow:row})}})'''),
        ('function Uy({original,transferWorkspace', 'function Uy({copying=false,original,transferWorkspace'),
        ('(Uy,{original:ne.original', '(Uy,{copying:ne.copying,original:ne.original'),
        ('originals=new Set(listRow?.indices||[])', 'originals=new Set(copying?[]:listRow?.indices||[])'),
        (' const groupsByScope=new Map', ''' if(copying&&!_.enabled)throw Error("请选择副本的班次或当天安排。");
 if(copying&&collisions.length)throw Error("这个范围和生效时间已有规则，请调整副本后再保存。");
 const groupsByScope=new Map'''),
        ('title:r?`定位并修改`:fresh&&!original?', 'title:r?`定位并修改`:copying?"复制考勤规则":fresh&&!original?'),
        ('function TransferRows({ list, employees, edit, remove })',
         'function TransferRows({ list, employees, edit, remove, copyTransfer, disabled })'),
        ('(0, jsx_runtime_1.jsxs)("span", { children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "text", onClick: () => edit(r)',
         '(0, jsx_runtime_1.jsxs)("span", { className:copyTransfer?"current-rule-actions":undefined, children: [copyTransfer && (0, jsx_runtime_1.jsx)("button",{type:"button",className:"text",disabled,onClick:()=>copyTransfer(r),children:"复制"}),(0, jsx_runtime_1.jsx)("button", { type: "button", className: "text", disabled, onClick: () => edit(r)'),
        (r'onClick: () => remove(r), children: "\u64A4\u9500"',r'disabled, onClick: () => remove(r), children: copyTransfer?"删除":"\u64A4\u9500"'),
        ('JxTransfers.TransferRows,{list:pe.transfers||[],employees:e.employees,edit:',
         '''JxTransfers.TransferRows,{list:pe.transfers||[],employees:e.employees,disabled:actionColumn&&(i||se),
 copyTransfer:actionColumn ? r=>{j(void 0);re({copying:true,fresh:true,original:r,slot:{...Ry,period:"date",when:r.from}})} : undefined,edit:'''),
        ('confirmAttendanceAction("撤销后，两个日期的排班一起恢复。","撤销临时调班","确认撤销")',
         'confirmAttendanceAction(actionColumn?"删除后，调出日与调入日的排班一起恢复。":"撤销后，两个日期的排班一起恢复。",actionColumn?"删除临时调班":"撤销临时调班",actionColumn?"确认删除":"确认撤销")'),
        ('confirmAttendanceAction(err.message,"撤销未完成","关闭")','confirmAttendanceAction(err.message,actionColumn?"删除未完成":"撤销未完成","关闭")'),
        ('scopes, original, initialDates = [], submitRef, onReady })','scopes, original, copyFrom, initialDates = [], submitRef, onReady })'),
        ('        if (!original)\n            return [newGroup', '        const seed=original??copyFrom;\n        if (!seed)\n            return [newGroup'),
        ('getTransferBands)(original);\n        return [{ key: 0, from: original.from, to: original.to, whole: original.whole,',
         'getTransferBands)(seed);\n        return [{ key: 0, from: seed.from, to: seed.to, whole: seed.whole,'),
        ('original,submitRef:transferSubmit','original:copying?undefined:original,copyFrom:copying?original:undefined,submitRef:transferSubmit')
    ]
    for before, after in edits:
        js = once(js, before, after)
    # 原验收包有独立编译入口；从仓库同一份 TypeScript 生成整班计算，避免两套口径。
    source = Path(__file__).resolve().parents[1] / 'src/domain/attendance-workbench/shift-transfer.ts'
    code = source.read_text(encoding='utf-8')
    start = code.index('function applyTimedMoves')
    stop = code.index('/** 按原班段', start)
    logic = code[start:stop].replace('export function adjustedDay', 'function adjustedDay')
    compiled = subprocess.run(
        ['node', '--input-type=module', '-e',
         'import {stripTypeScriptTypes} from "node:module";'
         'import {readFileSync} from "node:fs";'
         'process.stdout.write(stripTypeScriptTypes(readFileSync(0,"utf8")))'],
        input=logic, text=True, capture_output=True, check=True,
    ).stdout.replace('setCalendarDate(', 'calendar_ts_1.setCalendarDate(')
    start = js.index('function adjustedDay(')
    stop = js.index('function transferDayCounts(', start)
    js = once(js, js[start:stop], compiled)
    return once(js, 'jxBaseDay(e,t,n),e.roster?.plan?.transfers,t.id,n)',
                'jxBaseDay(e,t,n),e.roster?.plan?.transfers,t.id,n,d=>jxBaseDay(e,t,d))')


def build(base, output):
    """保持其他资源逐字节一致，仅登记新的入口脚本与弹窗专用样式。"""
    if base.resolve() == output.resolve():
        raise ValueError('输出路径须与基线包不同。')
    with base.open('rb') as handle:
        if hashlib.file_digest(handle, 'sha256').hexdigest() != BASE_SHA256:
            raise ValueError('请选择已确认的第 24 版列宽验收包。')
    css = (Path(__file__).resolve().parents[1] / 'src/membership/current-rule-actions.css').read_bytes()
    with ZipFile(base) as src:
        js = update(src.read('dist/assets/' + ENTRY).decode()).encode()
        entry = 'index-' + hashlib.sha256(js).hexdigest()[:12] + '.js'
        style = 'current-rule-actions-' + hashlib.sha256(css).hexdigest()[:12] + '.css'
        page = once(src.read('dist/index.html').decode(), ENTRY, entry)
        page = once(page, '</head>', '<link rel="stylesheet" href="./assets/' + style + '">\n</head>')
        output.parent.mkdir(parents=True, exist_ok=True)
        from tempfile import TemporaryDirectory
        with TemporaryDirectory(dir=output.parent) as scratch:
            staged = Path(scratch) / 'package.zip'
            with ZipFile(staged, 'w') as dest:
                for member in src.infolist():
                    item = copy(member)
                    if item.filename == 'dist/assets/' + ENTRY:
                        item.filename = 'dist/assets/' + entry
                        dest.writestr(item, js)
                        sheet = copy(member)
                        sheet.filename = 'dist/assets/' + style
                        dest.writestr(sheet, css)
                    elif item.filename == 'dist/index.html':
                        dest.writestr(item, page.encode())
                    else:
                        dest.writestr(item, src.read(member))
            with ZipFile(staged) as check:
                if check.testzip():
                    raise ValueError('验收包校验失败。')
            staged.replace(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    build(args.base, args.output)
