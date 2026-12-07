#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""镜像 Hey-sayiwanna/Surge-Modules 的 JDPure.sgmodule 到本仓库。

只做两件事：
  1. 把上游模块引用的脚本原样镜像到 jdpure/
  2. 把模块里的 script-path 换成本仓库 raw 地址（带 ?v= 版本参数，破 CDN/客户端缓存）

上游删库、改名、删文件都不影响已镜像的内容；上游有更新则下次同步自动跟上。
只依赖标准库；GitHub Actions 和本地 iSH 都能跑。
"""

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = "Yjwj205/surge-modules"
BRANCH = "main"
REPO_RAW = "https://raw.githubusercontent.com/%s/%s/jdpure" % (REPO, BRANCH)
UPSTREAM_REPO = "Hey-sayiwanna/Surge-Modules"
UPSTREAM_BRANCH = "main"
MODULE = "JDPure.sgmodule"
UPSTREAM_RAW = "https://raw.githubusercontent.com/%s/%s" % (UPSTREAM_REPO, UPSTREAM_BRANCH)
UA = "jdpure-surge-sync/1.0 (+https://github.com/%s)" % REPO

LOCAL = os.environ.get("JDPURE_LOCAL")


def log(m):
    print(m, flush=True)


def http_get(url, tries=4):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Cache-Control": "no-cache"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 * (i + 1))
    raise RuntimeError("下载失败 %s: %s" % (url, last))


def clone(tmp):
    dst = os.path.join(tmp, "upstream")
    try:
        subprocess.run(["git", "clone", "--depth", "1", "-q", "https://github.com/%s.git" % UPSTREAM_REPO, dst],
                       check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180)
    except Exception as e:  # noqa: BLE001
        log("git clone 上游失败：%s" % e)
        return None
    text = open(os.path.join(dst, MODULE), "rb").read().decode("utf-8")
    sha = subprocess.run(["git", "-C", dst, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    when = subprocess.run(["git", "-C", dst, "log", "-1", "--format=%cI"], capture_output=True, text=True).stdout.strip()
    return text, dst, sha, when


def load(tmp):
    if LOCAL:
        return open(os.path.join(LOCAL, MODULE), encoding="utf-8").read(), LOCAL, "local", ""
    got = clone(tmp)
    if got:
        return got
    try:
        return http_get(UPSTREAM_RAW + "/" + MODULE).decode("utf-8"), None, "raw", ""
    except Exception as e:  # noqa: BLE001
        log("上游取不到（%s），保持现镜像不动" % e)
        return None, None, "unreachable", ""


def script_urls(text):
    out = []
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        m = re.search(r"script-path\s*=\s*([^,\s]+)", s)
        if m and m.group(1).startswith("http") and m.group(1) not in out:
            out.append(m.group(1))
    return out


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def write(path, text):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def write_json(path, data):
    """写 upstream.json；如果除了 last_sync 之外什么都没变，就不动文件（避免每轮都产生提交）。"""
    new = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if os.path.exists(path):
        try:
            old = json.load(open(path, encoding="utf-8"))
            a, b = dict(old), dict(data)
            a.pop("last_sync", None)
            b.pop("last_sync", None)
            if a == b:
                return
        except Exception:  # noqa: BLE001
            pass
    write(path, new)


def main():
    tmp = tempfile.mkdtemp(prefix="jdpure-surge-")
    try:
        text, src, sha, when = load(tmp)
        if text is None:
            log("上游不可用，本次跳过")
            return 0

        ver = re.search(r"^#!\s*version\s*=\s*(\S+)", text, re.M)
        date = re.search(r"^#!\s*date\s*=\s*(\S+)", text, re.M)
        version = ver.group(1) if ver else "0"
        up_date = date.group(1) if date else ""
        log("上游 %s %s（版本 %s）" % (sha or "-", when, version))

        urls = script_urls(text)
        if not urls:
            raise SystemExit("模块里没有 script-path，可能上游结构变了")

        mirrored = {}
        new_text = text
        for u in urls:
            name = u.split("?")[0].rstrip("/").split("/")[-1]
            if LOCAL:
                p = os.path.join(LOCAL, name)
                raw = open(p, "rb").read() if os.path.exists(p) else http_get(u)
            elif src:
                p = os.path.join(src, name)
                raw = open(p, "rb").read() if os.path.exists(p) else http_get(u)
            else:
                try:
                    raw = http_get(u)
                except Exception:  # noqa: BLE001
                    bak = os.path.join(ROOT, name)
                    if not os.path.exists(bak):
                        raise
                    log("上游脚本取不到，使用本地备份 %s" % name)
                    raw = open(bak, "rb").read()
            digest = sha256(raw)
            write(os.path.join(ROOT, name), raw.decode("utf-8"))
            mirrored[name] = {"source": u, "sha256": digest}
            new_url = "%s/%s?v=%s-%s" % (REPO_RAW, name, version, digest[:8])
            new_text = re.sub(r"script-path\s*=\s*" + re.escape(u) + r"(?=[,\r\n]|$)", "script-path=" + new_url, new_text)
            log("镜像 %s（%d 字节）→ ?v=%s-%s" % (name, len(raw), version, digest[:8]))

        # 自检：所有 script-path 都已指向本仓库
        for line in new_text.splitlines():
            if "script-path" not in line:
                continue
            if REPO_RAW not in line:
                raise SystemExit("仍有未改写的 script-path：%s" % line.strip()[:120])

        if new_text != text:
            write(os.path.join(ROOT, MODULE), new_text)

        info = {
            "last_sync": time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()),
            "upstream_repo": UPSTREAM_REPO,
            "upstream_url": UPSTREAM_RAW + "/" + MODULE,
            "upstream_commit": sha,
            "upstream_commit_time": when,
            "upstream_version": version,
            "upstream_date": up_date,
            "upstream_sha256": sha256(text.encode("utf-8")),
            "mirror_url": "%s/%s" % (REPO_RAW, MODULE),
            "scripts": mirrored,
        }
        write_json(os.path.join(ROOT, "upstream.json"), info)

        report = [
            "# JDPure · Surge 镜像", "",
            "- 上游版本：`%s`（%s）" % (version, up_date),
            "- 上游提交：`%s` %s" % ((sha or "-")[:12], when),
            "- 模块 SHA-256：`%s`" % info["upstream_sha256"][:16],
            "- 镜像脚本：%s" % "、".join("`%s`" % n for n in mirrored),
            "",
            "安装（本仓库镜像）：",
            "",
            "```",
            "%s/%s" % (REPO_RAW, MODULE),
            "```",
            "",
        ]
        write(os.path.join(ROOT, "report.md"), "\n".join(report))
        log("完成：%s（%d 个脚本）" % (MODULE, len(mirrored)))
        return 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
