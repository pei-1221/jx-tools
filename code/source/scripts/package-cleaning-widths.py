"""在已验收的第 24 版 Windows ZIP 中接入同一份清洗列宽源码。"""
import argparse
import hashlib
import re
import subprocess
import tempfile
from copy import copy
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

SOURCE = Path(__file__).resolve().parents[1]
BASE_DIGEST = 'a3c17e10252723af6efa5df5698a8b5018b79d69dd37318d30eeb656fbfd26d2'
ENTRY = 'index-29d8147fcd97.js'


def replace_once(text, before, after):
    """仅在第 24 版对应位置出现一次时进行替换。"""
    if text.count(before) != 1:
        raise ValueError('第 24 版验收包入口与预期不一致。')
    return text.replace(before, after)


def asset_name(stem, data, suffix):
    """按内容给静态文件命名，避免浏览器混用不同版本。"""
    return stem + '-' + hashlib.sha256(data).hexdigest()[:12] + suffix


def build(base, output):
    """保留已验收的运行时、服务端、业务逻辑和启动脚本，仅接入清洗预览。"""
    if base.resolve() == output.resolve():
        raise ValueError('请为新验收包指定独立的输出文件。')
    with base.open('rb') as file:
        if hashlib.file_digest(file, 'sha256').hexdigest() != BASE_DIGEST:
            raise ValueError('请选择已验收的 Windows 第 24 版原包。')
    # 复用 Node 24 自带的类型擦除，从实际工作台源码生成独立浏览器模块。
    compiler = "import{readFileSync}from'node:fs';import{stripTypeScriptTypes}from'node:module';process.stdout.write(stripTypeScriptTypes(readFileSync(0,'utf8'),{mode:'transform'}))"
    module = subprocess.run(['node', '--disable-warning=ExperimentalWarning', '--input-type=module', '-e', compiler],
                            input=(SOURCE / 'src/cleaning/column-widths.ts').read_bytes(), stdout=subprocess.PIPE, check=True).stdout
    css = (SOURCE / 'src/cleaning/column-widths.css').read_bytes()
    module_name = asset_name('cleaning-widths', module, '.js')
    style_name = asset_name('cleaning-widths', css, '.css')
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(base) as old, tempfile.TemporaryDirectory(dir=output.parent) as folder:
        entry = old.read('dist/assets/' + ENTRY).decode()
        # 此编译产物中的 z 为当前清洗网格，t 为输入版本。取用原渲染器的格式化表达式。
        expression = re.search(r'renderCell:\(e,t,n\)=>\{let r=De\.get\(e\),i=(Ee\.get\([^;]+);if\(B\?\.action===`manual`', entry)
        if not expression:
            raise ValueError('未定位到清洗表格的原始显示格式。')
        formatter = expression[1]
        entry = replace_once(entry, 'i=' + formatter + ';if(B?.action===`manual`',
                             'i=jxCleanCellText(e,t,n);if(B?.action===`manual`')
        anchor = 'return(0,U.jsxs)(`section`,{className:`jq-workbench card`'
        entry = replace_once(entry, anchor, 'function jxCleanCellText(e,t,n){return ' + formatter + '}' +
                             'return(0,U.jsxs)(`section`,{ref:node=>jxCleanWidth(node,t,z,jxCleanCellText),className:`jq-workbench card`')
        entry = ("import {attachCleaningColumnWidths as jxCleanWidth} from './" + module_name + "';\n" + entry).encode()
        entry_name = asset_name('index', entry, '.js')
        html = replace_once(old.read('dist/index.html').decode(), ENTRY, entry_name)
        html = replace_once(html, '</head>', '<link rel="stylesheet" href="./assets/' + style_name + '">\n  </head>')
        staged = Path(folder) / output.name
        with ZipFile(staged, 'w', compression=ZIP_DEFLATED, compresslevel=6) as out:
            for member in old.infolist():
                info = copy(member)
                if member.filename == 'dist/assets/' + ENTRY:
                    info.filename = 'dist/assets/' + entry_name
                    data = entry
                elif member.filename == 'dist/index.html':
                    data = html.encode()
                else:
                    data = old.read(member)
                out.writestr(info, data)
            for name, data in [(module_name, module), (style_name, css)]:
                info = copy(old.getinfo('dist/assets/' + ENTRY))
                info.filename = 'dist/assets/' + name
                out.writestr(info, data)
        with ZipFile(staged) as new:
            if new.testzip():
                raise ValueError('新包完整性验证失败。')
        staged.replace(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    build(args.base, args.output)
