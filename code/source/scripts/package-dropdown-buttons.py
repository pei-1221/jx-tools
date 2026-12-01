"""由 10:23 验收包生成仅调整下拉按钮的 Windows 待验收包。"""
import argparse
from copy import copy
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

SOURCE = Path(__file__).resolve().parents[1]
EXPECTED = '5b90bc98b46a2256e93b075d48b19900e2f9194e7d1f2950fdc1b23b61431e40'


def package(base, target):
    if sha256(base.read_bytes()).hexdigest() != EXPECTED:
        raise ValueError('请选择 2026-11-30 10:23 的原始验收包')
    css = (SOURCE / 'src/cleaning/dropdown-buttons.css').read_bytes()
    asset = 'assets/dropdown-buttons-' + sha256(css).hexdigest()[:12] + '.css'
    with ZipFile(base) as old, ZipFile(target, 'x', ZIP_DEFLATED) as out:
        for item in old.infolist():
            data = old.read(item)
            if item.filename == 'dist/index.html':
                data = data.replace(b'</head>', f'<link rel="stylesheet" href="./{asset}">\n  </head>'.encode(), 1)
            out.writestr(copy(item), data)
        out.writestr('dist/' + asset, css)
        for name in ('jx-tool-panel-standard.md', 'dropdown-buttons-2026-12-01.png'):
            out.write(SOURCE / 'docs/baseline' / name, 'docs/baseline/' + name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path)
    parser.add_argument('target', type=Path)
    args = parser.parse_args()
    package(args.base, args.target)
