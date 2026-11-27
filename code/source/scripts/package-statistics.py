"""使用已验收的 Windows 运行时和本次实际构建的完整用户站，生成统计验收包。"""
import argparse
import hashlib
import os
import subprocess
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--base', type=Path, required=True, help='已验收的清洗列宽 Windows 整包')
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
with args.base.open('rb') as stream:
    if hashlib.file_digest(stream, 'sha256').hexdigest() != 'ddbed195a566a7c5109c38dd5dce28b3940168a6ec575726c5a9866c0aa97b56':
        raise ValueError('请选择已验收的数据清洗列宽 Windows 整包。')
# 离线单页构建也会写 dist。打包前按验收环境重建，避免误装无账号的离线站点。
env = {**os.environ, 'VITE_ACCOUNT_ENABLED': '1', 'VITE_MEMBERSHIP_PREVIEW': '1'}
subprocess.run(['npm.cmd' if os.name == 'nt' else 'npm', 'run', 'build'], cwd=root, env=env, check=True)
args.output.parent.mkdir(parents=True, exist_ok=True)
with ZipFile(args.base) as base, ZipFile(args.output, 'w', ZIP_DEFLATED) as out:
    for name in ('runtime/node.exe', 'runtime/LICENSE', 'package.json'):
        out.writestr(name, base.read(name))
    for name in base.namelist():
        if name.startswith('server/') and name.endswith('.ts'):
            out.write(root / name, name)
    for p in sorted((root / 'dist').rglob('*')):
        if p.is_file():
            out.write(p, p.relative_to(root))
    for p in sorted((root.parents[1] / 'docs/account').glob('*-draft.md')):
        out.write(p, 'docs/account/' + p.name)
    cmd = (root / 'local-test/account/Start-Windows.cmd').read_text().replace('--open-browser', '--open-browser --statistics')
    out.writestr('开始验收.cmd', cmd.replace('\n', '\r\n').encode('utf-8'))
    sample = root / 'local-test/statistics'
    out.write(sample / '验收说明.txt', '验收说明.txt')
    for p in sorted(sample.glob('*.csv')):
        out.writestr('示例数据/' + p.name, p.read_text(encoding='utf-8-sig').replace('\n', '\r\n').encode('utf-8-sig'))
with ZipFile(args.output) as check:
    if check.testzip():
        raise ValueError('验收包内容校验失败。')
