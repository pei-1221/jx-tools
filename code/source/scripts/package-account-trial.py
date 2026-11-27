"""将已构建的用户站和已核验的官方 Windows x64 Node 24 运行时打入本机验收包。"""
import argparse
import hashlib
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

parser = argparse.ArgumentParser()
parser.add_argument("--runtime", type=Path, required=True)
parser.add_argument("--checksums", type=Path, required=True)
parser.add_argument("--legal", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
match = re.fullmatch(r"(node-v24\.[0-9]+\.[0-9]+-win-x64)\.zip", args.runtime.name)
if not match:
    raise ValueError("需要 Node 24 官方 Windows x64 ZIP")
digest = hashlib.file_digest(args.runtime.open("rb"), "sha256").hexdigest()
if [digest, args.runtime.name] not in [row.split() for row in args.checksums.read_text().splitlines()]:
    raise ValueError("运行时摘要和官方 SHASUMS256.txt 不一致")
source_files = [
    "server/store.ts", "server/record-store.ts", "server/usage-event.ts", "server/vault.ts",
    "server/user-account/acceptance.ts", "server/user-account/service.ts",
    "server/user-account/http.ts", "server/user-account/membership.ts", "server/user-account/member-catalog.ts", "server/user-account/legal-page.ts", "server/user-account/password.ts",
]
args.output.parent.mkdir(exist_ok=True, parents=True)
with ZipFile(args.output, "w", compression=ZIP_DEFLATED, compresslevel=6) as out, ZipFile(args.runtime) as runtime:
    out.writestr("package.json", json.dumps({"type": "module", "private": True}))
    for file in [*source_files, "dist/index.html", "dist/SERVER-THIRD-PARTY-LICENSES.txt"]:
        out.write(root / file, file)
    for file in sorted((root / "dist/assets").rglob("*")):
        if file.is_file():
            out.write(file, file.relative_to(root))
    for name in ["user-agreement-draft.md", "privacy-policy-draft.md"]:
        out.write(args.legal / name, "docs/account/" + name)
    # 打包机的 Git 换行设置可能不同，交给 Windows 命令行的脚本统一使用 CRLF。
    launcher = (root / "local-test/account/Start-Windows.cmd").read_text(encoding="utf-8")
    out.writestr("开始验收.cmd", launcher.replace("\n", "\r\n").encode("utf-8"))
    out.write(root / "local-test/account/README.txt", "验收说明.txt")
    for name in ["node.exe", "LICENSE"]:
        out.writestr("runtime/" + name, runtime.read(match.group(1) + "/" + name))
