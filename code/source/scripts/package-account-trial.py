"""将用户站和已核验的 Node 24 Windows x64 运行时打入本机验收包。"""
import argparse
import csv
import hashlib
from datetime import date, timedelta
from io import StringIO
import json
import os
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
# 第 24 版已核验官方 Windows x64 发行包，并随附同一版本授权文本。
RUNTIME_HASHES = {
    "node.exe": "86fc4785327db5f5c7558dc6156c543b433c313e813a222e088086222ab4afa6",
    "LICENSE": "ed34dd8e3f0a78dbaf00d0444ce8e285b015b765379c2e17880455f70370f8e9",
}
SERVER_FILES = [
    "server/store.ts", "server/record-store.ts", "server/usage-event.ts", "server/vault.ts",
    "server/user-account/acceptance.ts", "server/user-account/service.ts", "server/user-account/http.ts",
    "server/user-account/membership.ts", "server/user-account/member-catalog.ts",
    "server/user-account/legal-page.ts", "server/user-account/password.ts",
]


def runtime_files(args):
    """校验官方下载包，或仅复用旧验收包中摘要明确的运行时文件。"""
    if args.runtime:
        match = re.fullmatch(r"(node-v24\.[0-9]+\.[0-9]+-win-x64)\.zip", args.runtime.name)
        if not match or not args.checksums:
            raise ValueError("需要 Node 24 官方 Windows x64 ZIP 及其 SHASUMS256.txt")
        with args.runtime.open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
        if [digest, args.runtime.name] not in [row.split() for row in args.checksums.read_text().splitlines()]:
            raise ValueError("官方运行时摘要不匹配")
        with ZipFile(args.runtime) as archive:
            return {name: archive.read(match[1] + "/" + name) for name in RUNTIME_HASHES}
    with ZipFile(args.runtime_from) as archive:
        files = {name: archive.read("runtime/" + name) for name in RUNTIME_HASHES}
    for name, data in files.items():
        if hashlib.sha256(data).hexdigest() != RUNTIME_HASHES[name]:
            raise ValueError("原验收包的运行时校验失败：" + name)
    return files


def windows_text(text):
    """Windows 记事本及命令行统一使用 UTF-8 与 CRLF。"""
    return text.replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-8")


def demo_attendance_csv():
    """按示例班次现场生成工作周，所有标识均为演示序号。"""
    month_start = date(2026, 11, 1)
    first_monday = month_start + timedelta(days=(-month_start.weekday()) % 7)
    start_hour = 9
    output = StringIO(newline="")
    rows = csv.writer(output)
    rows.writerow(["工号", "姓名", "部门", "日期", "打卡时间"])
    for demo in range(3):
        for weekday in range(5):
            offsets = (0, 2) if demo == 0 and weekday == 2 else (0, 3, 5, 9)
            for offset in offsets:
                rows.writerow([f"DEMO_{demo}", f"Demo {chr(65 + demo)}", f"GROUP_{demo % 2}",
                               (first_monday + timedelta(days=weekday)).isoformat(),
                               f"{start_hour + offset:02d}:00"])
    return output.getvalue().encode("utf-8-sig")


def write_member(archive, name, data):
    """固定 ZIP 条目时间与权限，避免因打包机器不同产生无关差异。"""
    info = ZipInfo(name)
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=6)


def build(args):
    """从同一份源码取得用户站、验收服务、协议和帮助，然后校验成品再替换目标。"""
    if args.output.resolve() == (args.runtime or args.runtime_from).resolve():
        raise ValueError("输出文件与输入运行时包不能相同")
    runtime = runtime_files(args)
    if args.attendance:
        # 本机账号与排班复用均为构建时开关。与本机后端同源，不配置云端账户或帮助服务。
        env = {**os.environ, "VITE_ACCOUNT_ENABLED": "1", "VITE_MEMBERSHIP_PREVIEW": "1",
               "VITE_HELP_ENV_ID": "", "VITE_HELP_PUBLIC_URL": ""}
        subprocess.run(["npm.cmd" if os.name == "nt" else "npm", "run", "build"], cwd=ROOT, env=env, check=True)
    dist = ROOT / "dist"
    for required in ["index.html", "SERVER-THIRD-PARTY-LICENSES.txt", "assets/THIRD-PARTY-LICENSES.txt"]:
        if not (dist / required).is_file():
            raise ValueError("请先完成用户站构建：" + required)
    launcher = (ROOT / "local-test/account/Start-Windows.cmd").read_text(encoding="utf-8")
    guide = ROOT / "local-test/account/README.txt"
    if args.attendance:
        launcher = launcher.replace("--open-browser", "--open-browser --attendance")
        guide = ROOT / "local-test/account/考勤排班验收.txt"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.output.parent) as temp:
        staged = Path(temp) / "trial.zip"
        with ZipFile(staged, "w") as archive:
            write_member(archive, "package.json", json.dumps({"type": "module", "private": True}).encode())
            for file in SERVER_FILES:
                write_member(archive, file, (ROOT / file).read_bytes())
            for file in sorted(dist.rglob("*")):
                if file.is_file():
                    write_member(archive, file.relative_to(ROOT).as_posix(), file.read_bytes())
            for name in ["user-agreement-draft.md", "privacy-policy-draft.md"]:
                write_member(archive, "docs/account/" + name, (args.legal / name).read_bytes())
            write_member(archive, "开始验收.cmd", windows_text(launcher))
            write_member(archive, "验收说明.txt", windows_text(guide.read_text(encoding="utf-8")))
            if args.attendance:
                write_member(archive, "排班验收示例.csv", demo_attendance_csv())
            for name, data in runtime.items():
                write_member(archive, "runtime/" + name, data)
        with ZipFile(staged) as archive:
            bad = archive.testzip()
            if bad:
                raise ValueError("ZIP 校验失败：" + bad)
        staged.replace(args.output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    runtime_group = parser.add_mutually_exclusive_group(required=True)
    runtime_group.add_argument("--runtime", type=Path, help="官方 Node 24 Windows x64 ZIP")
    runtime_group.add_argument("--runtime-from", type=Path, help="含第 24 版原运行时的 Windows 验收包")
    parser.add_argument("--checksums", type=Path, help="官方运行时对应的 SHASUMS256.txt")
    parser.add_argument("--legal", type=Path, default=ROOT.parents[1] / "docs/account")
    parser.add_argument("--attendance", action="store_true", help="重新构建完整用户站，打包考勤验收入口及示例")
    parser.add_argument("--output", type=Path, required=True)
    build(parser.parse_args())
