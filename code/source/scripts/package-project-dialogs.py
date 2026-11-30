"""基于 PR #28 的 Windows 验收包，仅替换项目弹窗和对应帮助。"""
from copy import copy
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile

SOURCE = Path(__file__).resolve().parents[1]
BASE = 'a753fad7a737e85e173e2e026311fe8f962c1743259cbe6f1c1b3310eec308e7'
REACT = "'react':f,'react/jsx-runtime':U"


def once(text, before, after):
    """确保补丁只作用在已核对的唯一位置。"""
    if text.count(before) != 1:
        raise ValueError(f'基线内容不匹配：{before[:70]}')
    return text.replace(before, after)


def compile_component(source, imports):
    """用仓库的 TypeScript 编译器生成与现有运行时兼容的组件。"""
    compiler = """const ts=require('typescript'), fs=require('node:fs');
    const input=fs.readFileSync(0,'utf8');
    const result=ts.transpileModule(input,{fileName:'component.tsx',reportDiagnostics:true,
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}});
    if(result.diagnostics.length)throw Error(ts.flattenDiagnosticMessageText(result.diagnostics[0].messageText,' '));
    process.stdout.write(result.outputText);"""
    compiled = subprocess.run(['node', '-e', compiler], input=source, text=True,
                              cwd=SOURCE, capture_output=True, check=True).stdout
    return '(()=>{const exports={},require=k=>({' + imports + '})[k];\n' + compiled + '\nreturn exports})()'


def patch(js):
    """沿用同一份源码构建列表、备份和恢复入口。"""
    src = SOURCE / 'src'
    storage = (src / 'domain/local-project.ts').read_text()
    extra = storage[storage.index('function archiveRange('):]
    bindings = 'const inStore=Zs,checkExpiry=Ys,projectKey=Xs,sameSnapshot=tc,identityKey=qs;\n'
    bindings += 'import {sourceForVersion,toolNames} from "./project.ts";\n'
    # 数据模块位于工具常量之前，用 getter 延迟解析工具名称。
    module = compile_component(bindings + extra + '\nexport {archiveRange}',
                               "'./project.ts':{sourceForVersion:Ta,get toolNames(){return _a}}")
    start, end = js.index('const jxContinuedStore='), js.index('const jxGuest=')
    js = js[:start] + 'const jxContinuedStore=' + module + ';' + js[end:]
    shared = REACT + ",'../domain/local-project':jxContinuedStore"
    kept = compile_component((src / 'project-ui/KeptProjects.tsx').read_text(), shared)
    start, end = js.index('const jxKept='), js.index('const jxGuestSave=')
    js = js[:start] + 'const jxKept=' + kept + ';' + js[end:]
    backup = compile_component((src / 'project-ui/ProjectBackup.tsx').read_text(), shared +
        ",'./KeptProjects':jxKept,'../ToolIcon':{ToolIcon:nC},'../workers/useDataTask':{useDataTask:db},'./FileTaskStatus':{FileTaskStatus:fb}")
    start, end = js.index('function wC({label:e,value:t,onChange:n})'), js.index('function DC({mode:e,onContinue:t})')
    js = js[:start] + 'const EC=' + backup + '.ProjectBackup;' + js[end:]
    js = once(js, "kept:d==='restore'&&n.owner&&f.createElement(jxKept.KeptProjects,{space:n,pick:", "space:n,onPick:")
    js = once(js, 't(restored.lastTool)\n    }})},d)', 't(restored.lastTool)\n    }},d)')
    js = once(js, 'children:`关闭项目菜单 ×`', '"aria-label":"关闭项目管理",children:"×"')
    js = once(js, '通过“恢复项目”选择备份文件', '打开“恢复项目”，点击“从备份文件恢复”选择项目包')
    return once(js, '项目备份走“恢复项目”，不要混用。', '项目备份从“恢复项目”里的“从备份文件恢复”打开。本机保留的项目按文件名、月份核对后，点对应的“恢复此项目”。')


def build(base, target):
    """校验原包，按内容指纹更新入口并保留原有 Windows 运行时。"""
    if sha256(base.read_bytes()).hexdigest() != BASE or base.resolve() == target.resolve():
        raise ValueError('请选择 7c323f7 对应的游客登录接续验收包和独立的输出路径。')
    with ZipFile(base) as src, ZipFile(target, 'w') as dst:
        script = next(n for n in src.namelist() if n.startswith('dist/assets/index-') and n.endswith('.js'))
        css = (SOURCE / 'src/project-ui/project-dialogs.css').read_bytes()
        content = patch(src.read(script).decode()).encode()
        script_name = f'dist/assets/index-{sha256(content).hexdigest()[:12]}.js'
        css_name = f'project-dialogs-{sha256(css).hexdigest()[:12]}.css'
        html = once(src.read('dist/index.html').decode(), Path(script).name, Path(script_name).name)
        html = once(html, '</head>', f'<link rel="stylesheet" href="./assets/{css_name}">\n  </head>')
        for item in src.infolist():
            out = copy(item)
            if item.filename == script:
                out.filename = script_name
                dst.writestr(out, content)
            elif item.filename == 'dist/index.html':
                dst.writestr(out, html.encode())
            else:
                dst.writestr(out, src.read(item))
        out = copy(src.getinfo('dist/index.html'))
        out.filename = 'dist/assets/' + css_name
        dst.writestr(out, css)
    with ZipFile(target) as built:
        if built.testzip():
            raise ValueError('生成的文件不完整。')


if __name__ == '__main__':
    build(*map(Path, sys.argv[1:]))
