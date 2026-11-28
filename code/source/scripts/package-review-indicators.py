"""从已验收的 A 版考勤包生成待核对提示验收包。"""
import argparse
from copy import copy
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

BASE_DIGEST = '4ade2f3eb52ebe102ae06d6b4eb66d664c74f291fe18e2032646c5518689708d'
JS = 'dist/assets/index-fd6e2a0ae82c.js'
CSS = 'dist/assets/index-6146b2ab7a58.css'


def replace_once(content, before, after):
    if content.count(before) != 1:
        raise ValueError('验收基线与预期不符。')
    return content.replace(before, after)


def build(source, destination):
    if source.resolve() == destination.resolve() or sha256(source.read_bytes()).hexdigest() != BASE_DIGEST:
        raise ValueError('请选择已验收的 A 版原包，并指定新的输出路径。')
    with ZipFile(source) as base, TemporaryDirectory(dir=destination.parent) as tmp:
        js = base.read(JS).decode()
        before = 'className:`tone`in e?e.tone:``,children:[(0,U.jsx)(Ab,{name:e.icon})'
        after = '"data-review-cleared":e.label===`待核对`&&e.value===0?"":void 0,' + before
        js = replace_once(js, before, after)
        guide = 'c===`monthly`&&(0,U.jsxs)(`span`,{className:`pending-review-guide`'
        js = replace_once(js, guide, guide.replace('&&(0,U', '&&t.some(day=>day.pending)&&(0,U'))
        css = base.read(CSS) + b'\n.review-metrics>[data-review-cleared]>svg{visibility:hidden}.review-metrics>[data-review-cleared] strong{color:inherit}\n'
        assets = {JS: js.encode(), CSS: css}
        html = base.read('dist/index.html').decode()
        names = {}
        for path, data in assets.items():
            name = 'index-' + sha256(data).hexdigest()[:12] + Path(path).suffix
            html = replace_once(html, Path(path).name, name)
            names[path] = 'dist/assets/' + name
        staged = Path(tmp) / 'output.zip'
        with ZipFile(staged, 'w') as out:
            for item in base.infolist():
                info = copy(item)
                path = item.filename
                info.filename = names.get(path, path)
                data = html.encode() if path == 'dist/index.html' else assets[path] if path in assets else base.read(item)
                out.writestr(info, data)
        with ZipFile(staged) as result:
            if result.testzip():
                raise ValueError('压缩包校验失败。')
        staged.replace(destination)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    build(args.source, args.destination)
