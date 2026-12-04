"""从已构建的 dist 与本机服务源码生成 Windows x64 验收包。"""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
REFERENCE_SHA = "008e373a983ef21e8d598c14f1c7b9f9875c36c56e7881c0190bc06c237dbe44"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write_application(out):
    if not (ROOT / "dist/index.html").is_file():
        raise FileNotFoundError("请先执行 npm run build:windows")
    out.writestr("package.json", json.dumps({"type": "module", "private": True}))
    launcher = (ROOT / "local-test/account/Start-Windows.cmd").read_text(encoding="utf-8")
    out.writestr("开始验收.cmd", launcher.replace("\n", "\r\n").encode("utf-8"))
    for dirname in ("dist", "server/guide"):
        for file in sorted((ROOT / dirname).rglob("*")):
            if file.is_file():
                out.write(file, file.relative_to(ROOT))
    for name in ("store", "record-store", "usage-event", "vault"):
        file = f"server/{name}.ts"
        out.write(ROOT / file, file)
    for name in ("acceptance", "service", "http", "membership", "member-catalog", "legal-page", "password"):
        file = f"server/user-account/{name}.ts"
        out.write(ROOT / file, file)


def write_reference_materials(out, path):
    if digest(path) != REFERENCE_SHA:
        raise ValueError("验收原包指纹不符")
    with ZipFile(path) as reference:
        for name in reference.namelist():
            if not name.endswith("/") and (name.startswith(("docs/", "验收样表/", "开发接入/")) or
                    name in ("runtime/node.exe", "runtime/LICENSE", "验收说明.txt")):
                out.writestr(name, reference.read(name))


def write_official_materials(out, args):
    match = re.fullmatch(r"(node-v24\.[0-9]+\.[0-9]+-win-x64)\.zip", args.runtime.name)
    if not match:
        raise ValueError("需要 Node 24 官方 Windows x64 ZIP")
    checksums = [line.split() for line in args.checksums.read_text().splitlines()]
    if [digest(args.runtime), args.runtime.name] not in checksums:
        raise ValueError("运行时摘要和官方 SHASUMS256.txt 不一致")
    with ZipFile(args.runtime) as runtime:
        for name in ("node.exe", "LICENSE"):
            out.writestr("runtime/" + name, runtime.read(match.group(1) + "/" + name))
    for name in ("user-agreement-draft.md", "privacy-policy-draft.md"):
        out.write(args.legal / name, "docs/account/" + name)
    out.write(ROOT / "local-test/account/README.txt", "验收说明.txt")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference-windows", type=Path, help="从指定验收原包读取运行时、样表和说明")
    parser.add_argument("--runtime", type=Path)
    parser.add_argument("--checksums", type=Path)
    parser.add_argument("--legal", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    official = (args.runtime, args.checksums, args.legal)
    if (args.reference_windows and any(official)) or (not args.reference_windows and not all(official)):
        parser.error("选择 --reference-windows 或同时传入 --runtime、--checksums、--legal")
    if args.reference_windows and args.output.resolve() == args.reference_windows.resolve():
        parser.error("输出路径须与验收原包分开")
    args.output.parent.mkdir(exist_ok=True, parents=True)
    with NamedTemporaryFile(dir=args.output.parent, delete=False) as temp:
        provisional = Path(temp.name)
    try:
        with ZipFile(provisional, "w", compression=ZIP_DEFLATED, compresslevel=6) as out:
            write_application(out)
            if args.reference_windows:
                write_reference_materials(out, args.reference_windows)
            else:
                write_official_materials(out, args)
        with ZipFile(provisional) as out:
            if out.testzip():
                raise ValueError("生成包校验失败")
        os.replace(provisional, args.output)
    finally:
        provisional.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
