"""从已运行 npm ci 的仓库生成账号后端的腾讯云本地代码 ZIP。"""
import argparse
import gzip
import io
import json
import re
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import zipfile

SERVER_FILES = (
    "ses.ts", "vault.ts", "cloudbase-store.ts", "user-account/http.ts", "user-account/membership.ts", "user-account/member-catalog.ts",
    "user-account/password.ts", "user-account/legal-page.ts", "user-account/service.ts", "user-account/start.ts",
)


def runtime_dependencies(source, build):
    """提取账号运行依赖，逐项核对项目锁文件，并保留第三方原始文件与许可证。"""
    manifest = json.loads((source / "package.json").read_text(encoding="utf-8"))
    package = {k: manifest[k] for k in ("version", "private", "type", "engines", "overrides")}
    package.update(name="jx-account-preview", dependencies={"@cloudbase/node-sdk": manifest["dependencies"]["@cloudbase/node-sdk"]})
    (build / "package.json").write_text(json.dumps(package, indent=2) + "\n", encoding="utf-8")
    shutil.copyfile(source / "package-lock.json", build / "package-lock.json")
    subprocess.run([shutil.which("npm") or "npm", "install", "--offline", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=build, check=True)
    locked = json.loads((source / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    deps = json.loads((build / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    with (build / "runtime-dependencies.tar.gz").open("wb") as out, gzip.GzipFile(filename="", fileobj=out, mode="wb", mtime=0) as zipped, tarfile.open(fileobj=zipped, mode="w") as tar:
        for key, item in sorted(deps.items()):
            if not key:
                continue
            if not key.startswith("node_modules/") or ".." in Path(key).parts:
                raise ValueError(f"依赖目录异常 {key}")
            installed = source / key
            identity = json.loads((installed / "package.json").read_text(encoding="utf-8"))
            if not item.get("integrity") or locked[key]["integrity"] != item["integrity"] or identity["version"] != item["version"]:
                raise ValueError(f"依赖与项目锁文件不一致 {key}")
            for f in sorted(installed.rglob("*")):
                parts = f.relative_to(installed).parts
                if "node_modules" in parts or ".git" in parts or not f.is_file():
                    continue
                if f.is_symlink() or f.name.startswith(".env") or f.name == ".npmrc":
                    raise ValueError(f"请复核运行依赖中的文件 {key}/{f.name}")
                data = f.read_bytes()
                info = tarfile.TarInfo(f.relative_to(source).as_posix())
                info.size = len(data)
                info.mode = 0o755 if f.stat().st_mode & 0o111 else 0o644
                tar.addfile(info, io.BytesIO(data))
    license_script = "import {runtimeLicenses} from './scripts/runtime-licenses.mjs'; import {writeFile} from 'node:fs/promises'; await writeFile(process.argv[2],await runtimeLicenses(process.argv[1]))"
    subprocess.run(["node", "--input-type=module", "-e", license_script, str(build / "package-lock.json"), str(build / "THIRD-PARTY-LICENSES.txt")], cwd=source, check=True)


def create_archive(repository, output, legal=None, closed_mailbox=None, legal_version=None):
    """只归档账号运行入口、两份协议、运行依赖和构建文件。"""
    source = repository / "code/source"
    docs = legal or repository / "docs/account"
    closed = closed_mailbox is not None or legal_version is not None
    if closed:
        if not legal or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}', legal_version or ''):
            raise ValueError('封闭包需要专用协议目录与协议版本')
        if (not closed_mailbox or len(closed_mailbox) > 254 or
                not re.fullmatch(r'[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)+', closed_mailbox)):
            raise ValueError('封闭包需要单个已确认的小写测试邮箱')
        for name in ('terms.md', 'privacy.md'):
            body = (docs / name).read_text(encoding='utf-8')
            if not body.strip() or re.search('审核稿|【待填|正式发布前填写', body):
                raise ValueError('封闭包只接受经确认的两份测试说明')
    with tempfile.TemporaryDirectory() as tmp:
        build = Path(tmp)
        runtime_dependencies(source, build)
        files = [(source / "server" / f, "server/" + f) for f in SERVER_FILES]
        policy = source / "server/user-account/build-policy.ts"
        bootstrap = source / "deploy/account-cloudbase-start.mjs"
        if closed:
            policy = build / "build-policy.ts"
            config = json.dumps({"mailbox": closed_mailbox, "version": legal_version}, ensure_ascii=True)
            policy.write_text("export const closedPreview = Object.freeze(" + config + ")\n", encoding="utf-8")
            bootstrap = build / "start.mjs"
            bootstrap.write_text("await import('./server/user-account/start.ts')\n", encoding="utf-8")
        files += [
            (policy, "server/user-account/build-policy.ts"),
            (source / "deploy/account-cloudbase.Dockerfile", "Dockerfile"),
            (bootstrap, "start.mjs"),
            (docs / ("terms.md" if closed else "user-agreement-draft.md"), "legal/terms.md"),
            (docs / ("privacy.md" if closed else "privacy-policy-draft.md"), "legal/privacy.md"),
        ]
        files += [(build / f, f) for f in ("package.json", "package-lock.json", "THIRD-PARTY-LICENSES.txt", "runtime-dependencies.tar.gz")]
        with zipfile.ZipFile(output, "w") as archive:
            for path, name in sorted(files, key=lambda item: item[1]):
                entry = zipfile.ZipInfo(name)
                entry.external_attr = 0o100644 << 16
                entry.compress_type = zipfile.ZIP_STORED if name.endswith(".gz") else zipfile.ZIP_DEFLATED
                archive.writestr(entry, path.read_bytes())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--repository", type=Path, default=Path(__file__).resolve().parents[3])
    parser.add_argument("--legal", type=Path, help="可选的私有协议目录")
    parser.add_argument("--closed-mailbox", help="将单一测试邮箱固定在封闭包内")
    parser.add_argument("--legal-version", help="本次封闭验收的协议版本")
    args = parser.parse_args()
    create_archive(args.repository.resolve(), args.output.resolve(), args.legal, args.closed_mailbox, args.legal_version)
