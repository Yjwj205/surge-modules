#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跟随 muktsoen/SurgeRules 的 MT.sgmodule，生成本仓库的美团模块。

原则：**以上游为基线，一个字节都不多改**。上游怎么去广告、怎么清 AI 小团，
这里原样保留（脚本 MT-1~MT-8、全量 MITM、mquic 拦截、广告 IP 段都不动）。

只额外修两个实测出来的问题：
  1. 放行美团自家 HTTPDNS（上游 REJECT 掉之后，App 拿不到预解析 IP，
     每个域名都要现走一遍 DoH，实测冷查 67–85ms/个）
  2. 放行美团/点评自有网段的 IP-CIDR 拦截（App 用 HTTPDNS 的 IP 直连时会被误杀，
     实证：评价页打开瞬间 8 条 TCP 202.90.110.46/202.90.108.13:443 全被 REJECT，评论一片空白）

上游取不到 / 结构变了就保持现有文件不动。只依赖标准库。
"""

import json
import os
import re
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
MODULE_PATH = os.path.join(ROOT, "meituan-lite.sgmodule")
STATE_PATH = os.path.join(ROOT, "upstream.json")

UPSTREAM_URL = "https://raw.githubusercontent.com/muktsoen/SurgeRules/main/MT.sgmodule"
UA = "meituan-module-sync/2.0 (+https://github.com/Yjwj205/surge-modules)"

# 保留上游的 [MITM]，只去掉 httpdns 那两个（它们已经 DIRECT，不再需要解密）
MITM_DROP = ("httpdns.meituan.com", "httpdnsmultiapi.meituan.com")

# 放行：美团自家 HTTPDNS（按域名）
ALLOW_HTTPDNS_DOMAINS = (
    "httpdns.meituan.com",
    "httpdnsvip.meituan.com",
    "httpdnsmultiapi.meituan.com",
    "httpdnsmultiapivip.meituan.com",
    "dnspod.meituan.httpdns.qcloud.com",
    "dnspod.meituan.httpdns.start.qcloud.com",
)

# 放行：美团/点评自有网段（上海联通 AS17621 点评主网 + 美团网关/CDN 段）。
# 这些段既跑广告也跑正常接口，App 按 IP 直连时按 /32 拦会打死正常请求。
# 取代上游 MT-1：同一个请求上 Surge 只会跑一条 http-response 脚本，
# 所以把「清 AI 小团 + 记录结构」合并进我们自己的脚本，路径固定在本仓库。
OURS_SCRIPT_NAME = "MT-HOME"
OURS_SCRIPT = ("%s = type=http-response,pattern=^https?://apimobile\\.meituan\\.com/aggroup/indexTab,"
               "script-path=https://raw.githubusercontent.com/Yjwj205/surge-modules/main/meituan/mt-home.js,"
               "requires-body=true" % OURS_SCRIPT_NAME)

MEITUAN_IP_PREFIXES = (
    "202.90.",
    "203.76.217.",
    "103.202.146.",
    "101.50.8.",
    "103.63.160.",
    "103.37.15",
)


def log(m):
    print(m, flush=True)


def http_get(url, tries=4):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Cache-Control": "no-cache"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read().decode("utf-8")
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 * (i + 1))
    raise RuntimeError("下载失败 %s: %s" % (url, last))


def parse_header(lines):
    info = {"name": "", "desc": "", "author": "", "updated": "", "version": ""}
    for l in lines:
        s = l.strip()
        if s.startswith("#!name="):
            info["name"] = s[len("#!name="):].strip()
        elif s.startswith("#!desc="):
            info["desc"] = s[len("#!desc="):].strip()
        elif s.startswith("#!author="):
            info["author"] = s[len("#!author="):].strip()
        elif "更新时间" in s:
            info["updated"] = s.split("更新时间：")[-1].strip()
    m = re.search(r"(\d+(?:\.\d+)+)", info["name"])
    if m:
        info["version"] = m.group(1)
    return info


def host_of_rule(line):
    """从 DOMAIN/URL 规则里取出主机名（用于判断是不是 httpdns 域）。"""
    low = line.strip().lower()
    for d in ALLOW_HTTPDNS_DOMAINS:
        if d in low:
            return d
    return None


def is_allowed_ip(line):
    s = line.strip()
    if not s.startswith("IP-CIDR,") and not s.startswith("IP-CIDR6,"):
        return False
    try:
        cidr = s.split(",")[1].strip()
    except IndexError:
        return False
    return cidr.startswith(MEITUAN_IP_PREFIXES)


def build_header(info):
    up = []
    if info["version"]:
        up.append("v" + info["version"])
    if info["updated"]:
        up.append(info["updated"])
    upstr = " / ".join(up) or "未知版本"
    return [
        "#!name=美团App 净化版（自用）",
        "#!desc=直接跟随 muktsoen/SurgeRules 的 MT.sgmodule（当前 %s），去广告、清 AI 小团等逻辑"
        "与上游完全一致；仅额外放行美团 HTTPDNS 与美团/点评自有网段的 IP 拦截（修启动慢与评价页空白）" % upstr,
        "#!author=上游 TG@ZenMoFiShi（muktsoen 转换）；本仓库自动改写",
        "#!homepage=https://github.com/muktsoen/SurgeRules",
        "# 自动生成，请勿手改 —— 改动请提到 meituan/sync.py",
        "",
    ]


def transform(text):
    lines = text.replace("\r\n", "\n").split("\n")
    info = parse_header(lines)
    if "[Rule]" not in [l.strip() for l in lines]:
        raise RuntimeError("上游结构异常：找不到 [Rule]")

    out, section = [], None
    released_domains, released_ips, header_done = [], [], False

    for raw in lines:
        line = raw.rstrip()
        s = line.strip()

        if s.startswith("[") and s.endswith("]"):
            if not header_done:
                out.extend(build_header(info))
                header_done = True
            section = s
            out.append(s)
            continue

        if section is None:
            continue

        if section == "[Rule]" and s and not s.startswith("#"):
            if host_of_rule(s):
                released_domains.append(s)
                out.append("# 已放行（美团 HTTPDNS）： " + s)
                continue
            if is_allowed_ip(s):
                released_ips.append(s)
                out.append("# 已放行（美团/点评自有网段，按 IP 拦会伤正常请求）： " + s)
                continue

        if section == "[Script]" and s.startswith("MT-1 ="):
            out.append("# 已被本仓库脚本取代： " + s)
            out.append(OURS_SCRIPT)
            continue

        if section == "[MITM]" and s.lower().startswith("hostname"):
            # 只从上游列表里摘掉 httpdns 两个域，其余原样
            body = s.split("=", 1)[1]
            parts = [p.strip() for p in body.split(",") if p.strip()]
            kept = [p for p in parts if p not in MITM_DROP]
            line = "hostname = " + ", ".join(kept)
            s = line

        out.append(line)

    if not header_done:
        out = build_header(info) + out

    result = re.sub(r"\n{3,}", "\n\n", "\n".join(out)).rstrip() + "\n"
    return result, info, released_domains, released_ips


def self_check(text):
    """确认改动没被上游打回原形。任何一条不过就拒绝写入。"""
    problems = []
    in_rule = False
    for raw in text.splitlines():
        s = raw.strip()
        if s.startswith("[") and s.endswith("]"):
            in_rule = s == "[Rule]"
            continue
        if not s or s.startswith("#"):
            continue
        if in_rule and host_of_rule(s):
            problems.append("仍有生效的美团 HTTPDNS 拦截：%s" % s)
        if in_rule and is_allowed_ip(s):
            problems.append("仍有生效的美团网段 IP 拦截：%s" % s)

    for sec in ("[Rule]", "[Script]", "[MITM]"):
        if sec not in text:
            problems.append("缺少段落 %s" % sec)
    # 上游的 8 个脚本必须都在（去广告/清小团就靠它们）
    if OURS_SCRIPT_NAME not in text:
        problems.append("缺少本仓库首页脚本 %s" % OURS_SCRIPT_NAME)
    if text.count("type=http-response") < 8:
        problems.append("脚本数量不对：上游应有 8 条 http-response 脚本")
    return problems


def main():
    local = os.environ.get("MEITUAN_LOCAL")
    if local:
        text = open(local, encoding="utf-8").read()
        log("读取本地上游文件：%s" % local)
    else:
        try:
            text = http_get(UPSTREAM_URL)
        except Exception as e:  # noqa: BLE001
            log("上游不可达，保持现有模块不动：%s" % e)
            return 0

    try:
        result, info, rel_domains, rel_ips = transform(text)
    except Exception as e:  # noqa: BLE001
        log("转换失败，保持现有模块不动：%s" % e)
        return 0

    problems = self_check(result)
    if problems:
        log("自检失败，拒绝覆盖现有模块：")
        for p in problems:
            log("  - " + p)
        return 1

    old = ""
    if os.path.exists(MODULE_PATH):
        old = open(MODULE_PATH, encoding="utf-8").read()
    if old != result:
        with open(MODULE_PATH, "w", encoding="utf-8") as f:
            f.write(result)
        log("已更新模块")
    else:
        log("模块无变化")

    state = {
        "upstream_url": UPSTREAM_URL,
        "upstream_name": info["name"],
        "upstream_version": info["version"],
        "upstream_updated": info["updated"],
        "synced_at": "",
        "released_httpdns": rel_domains,
        "released_ips": rel_ips,
        "module_lines": len(result.splitlines()),
    }
    old_state = {}
    if os.path.exists(STATE_PATH):
        try:
            old_state = json.load(open(STATE_PATH, encoding="utf-8"))
        except Exception:  # noqa: BLE001
            old_state = {}

    def strip(d):
        return {k: v for k, v in d.items() if k != "synced_at"}

    if strip(old_state) != strip(state):
        state["synced_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        with open(STATE_PATH, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, indent=2)
            f.write("\n")
        log("已更新 upstream.json")
    else:
        log("上游状态无变化")

    log("放行 HTTPDNS %d 条、网段 IP %d 条，共 %d 行"
        % (len(rel_domains), len(rel_ips), len(result.splitlines())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
