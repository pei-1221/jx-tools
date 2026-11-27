"""使用已验收的 Windows ZIP 和版本配方重建验收包，默认沿用第 23 版排休配方。"""
import argparse
import base64
import binascii
import hashlib
import json
import re
import tempfile
from copy import copy
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

SOURCE = Path(__file__).resolve().parents[1]
RECIPE = SOURCE / 'docs/acceptance/attendance-rest-v23/changes.json'
INLINE_PNG = re.compile(r'data:image/png;base64,([A-Za-z0-9+/=]+)')


def sha256(data):
    """返回内容摘要，用于核对验收包成员和帮助截图。"""
    return hashlib.sha256(data).hexdigest()


def contents_sha256(archive):
    """逐个校验条目，以名称和内容确定版本，可兼容重新压缩及时间戳差异。"""
    names = archive.namelist()
    if len(names) != len(set(names)):
        raise ValueError('验收包包含重名条目。')
    members = [(name, sha256(archive.read(name))) for name in sorted(names)]
    manifest = json.dumps(members, ensure_ascii=False, separators=(',', ':'))
    return sha256(manifest.encode())


def replace_exact(text, old, new, expected=1):
    """源片段与匹配次数都正确时才替换，以保留其他模块及旧模板兼容分支。"""
    if text.count(old) != expected:
        raise ValueError(f'验收包片段与预期不符：{old[:80]}')
    return text.replace(old, new)


def image_bytes(filename, expected, help_shots):
    """优先使用指定目录中同名的公共帮助图，两种来源均须通过相同的内容校验。"""
    path = SOURCE / filename
    if help_shots is not None and Path(filename).parent == Path('src/attendance/help-shots'):
        alternative = help_shots / path.name
        if alternative.is_file():
            path = alternative
    data = path.read_bytes()
    if sha256(data) != expected:
        raise ValueError(f'图片与配方中的目标版本不一致：{filename}')
    return data


def update_assets(script, recipe, help_shots):
    """应用本次可审阅的代码差异，并按旧图摘要替换指定的内嵌截图。"""
    for old, new, count in recipe['context_replacements']:
        script = replace_exact(script, old, new, count)

    images = dict(recipe['images'])

    def replace_image(match):
        """跳过未变更的内嵌资源，更新时校验 Git 中的图片字节。"""
        try:
            original = base64.b64decode(match[1], validate=True)
        except binascii.Error:
            return match[0]
        replacement = images.pop(sha256(original), None)
        if replacement is None:
            return match[0]
        filename, expected = replacement
        data = image_bytes(filename, expected, help_shots)
        return 'data:image/png;base64,' + base64.b64encode(data).decode('ascii')

    script = INLINE_PNG.sub(replace_image, script)
    if images:
        raise ValueError(f'验收包未包含 {len(images)} 张预期的原图。')
    return script.encode()


def build(base, output, help_shots=None, recipe_path=RECIPE):
    """保留上一版其余条目，验证新包各成员后再生成最终输出。"""
    if base.resolve() == output.resolve():
        raise ValueError('输出路径须与输入包路径不同。')
    if help_shots is not None and not help_shots.is_dir():
        raise ValueError('帮助截图目录不存在。')
    recipe = json.loads(recipe_path.read_text(encoding='utf-8'))
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(base) as old:
        if contents_sha256(old) != recipe['input_contents_sha256']:
            raise ValueError('输入内容与配方要求的基准验收包不一致。')
        before, after = recipe['input_js'], recipe['output_js']
        script = update_assets(old.read(before).decode(), recipe, help_shots)
        index = replace_exact(old.read('dist/index.html').decode(), Path(before).name, Path(after).name)
        guide = old.read('验收说明.txt').decode()
        for original, updated in recipe['guide_replacements']:
            guide = replace_exact(guide, original, updated)
        replacements = {
            before: (after, script),
            'dist/index.html': ('dist/index.html', index.encode()),
            '验收说明.txt': ('验收说明.txt', (guide + recipe['guide_append']).encode()),
        }
        with tempfile.TemporaryDirectory(dir=output.parent) as folder:
            staged = Path(folder) / output.name
            with ZipFile(staged, 'w', compression=ZIP_DEFLATED, compresslevel=6) as new:
                for info in old.infolist():
                    if info.filename in replacements:
                        name, data = replacements[info.filename]
                        updated_info = copy(info)
                        updated_info.filename = name
                        new.writestr(updated_info, data)
                    else:
                        new.writestr(copy(info), old.read(info.filename))
            with ZipFile(staged) as result:
                if contents_sha256(result) != recipe['output_contents_sha256']:
                    raise ValueError('重建内容与配方要求的目标验收包不一致。')
            staged.replace(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', type=Path, required=True, help='配方对应的原版 Windows ZIP')
    parser.add_argument('--output', type=Path, required=True, help='新包输出路径')
    parser.add_argument('--help-shots', type=Path, help='可选的本地公共截图目录，未提供的同名图片从仓库读取')
    parser.add_argument('--recipe', type=Path, default=RECIPE, help='版本配方 changes.json，默认重建第 23 版')
    args = parser.parse_args()
    build(args.base, args.output, args.help_shots, args.recipe)
    print(f'已生成并验证 Windows 验收包：{args.output}')
