#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跟随 muktsoen/SurgeRules 的 MT.sgmodule，生成本仓库的美团净化版模块。

上游每天自动同步 ZenmoFeiShi/Qx 的 MT.snippet，这里只做「减法」，不改上游任何净化逻辑：
  1. 放行美团自家 HTTPDNS（上游 REJECT → 注释掉，写进「已放行」列表）
  2. 放行 mquic-*.meituan.com（不阻断 QUIC）
  3. [MITM] 收窄到真正需要改响应体的 5 个域
  4. [Script] 补 script-update-interval=86400（上游没写，Surge 默认会频繁回源）

上游取不到 / 结构变了就保持现有文件不动，退出码 0，不让 Actions 变红。
只依赖标准库；GitHub Actions 和本地都能跑。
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
UA = "meituan-module-sync/1.0 (+https://github.com/Yjwj205/surge-modules)"

MODULE_NAME = "美团App 净化版（自用）"
MITM_HOSTS = [
    "apimobile.meituan.com",
    "feedguess.meituan.com",
    "mop.meituan.com",
    "mt-personalcenter.meituan.com",
]
# 不 MITM 的域：assistify 是美团启动时的 Horn 配置服务，MITM 后客户端握手完就挂 20+ 秒
# （日志：MITM failed ... certificate pinning），导致整场启动卡住；对应的 MT-6 脚本一并丢弃。
DROP_SCRIPT_HOSTS = ("assistify.meituan.com",)
# 不能按 IP 拦的地址：这些 IP 本身是美团自己的 L7 网关/CDN 段，
# httpdnsmultiapivip.meituan.com → 103.37.152.224、httpdnsvip.meituan.com → 103.37.155.60 就落在这里，
# 按 IP 拦会把 HTTPDNS 的「按 IP 直连」请求也打死（日志实证：Rule matched IP-CIDR 103.37.152.224/32）。
# 同一批 IP 还承载正常接口/图片，拦了弊大于利，统一放行。
# 不能按 IP 拦的网段：这些是美团/点评自家的网络（上海联通 AS17621），
# 既跑广告也跑正常接口，App 用 HTTPDNS 拿到 IP 后会「按 IP 直连」，
# 按 IP 拦会直接把正常请求打死（日志实证：评价页打开瞬间，
# 8 条 TCP 202.90.110.46/202.90.108.13:443 全被 REJECT）。
# 本仓库额外加的拦截（上游没有）：
#   assistify = AI 小团/Horn 配置，直接 REJECT 而不是 MITM（MITM 会握手后空挂 20+ 秒），
#               REJECT 是立刻 RST，App 走兜底，不给它 AI 技能位
#   mads      = 美团广告投送服务（约 6KB/次），首页/外卖的推荐位广告都由它下发
EXTRA_RULES = (
    "DOMAIN,assistify.meituan.com,REJECT,extended-matching",
    "DOMAIN,mads.meituan.com,REJECT,extended-matching",
)

MEITUAN_IP_PREFIXES = (
    "202.90.",       # 点评主网段（m.dianping.com → 202.90.108.5/110.13）
    "203.76.217.",   # 同上，上海联通
    "103.202.146.",  # 同上
    "101.50.8.",     # 美团网关（h.meituan.com → 101.50.8.134）
    "103.63.160.",   # 美团 CDN/网关
    "103.37.15",     # 美团 API 网关（103.37.152.x / 155.x，含 httpdns 服务端）
)
MEITUAN_SUFFIX = ("meituan", "sankuai", "dianping", "qcloud")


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
    """提取上游头部信息。"""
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


def is_released_rule(line):
    """判断这条规则是否属于「本仓库要放行」的部分。"""
    low = line.strip().lower()
    if not low or low.startswith("#"):
        return False
    if low.startswith("domain-wildcard") and "mquic" in low and any(k in low for k in MEITUAN_SUFFIX):
        return True
    if not low.startswith("domain,"):
        return False
    if "httpdns" not in low:
        return False
    return any(k in low for k in MEITUAN_SUFFIX)


def transform(text):
    lines = text.replace("\r\n", "\n").split("\n")
    info = parse_header(lines)

    if "[Rule]" not in [l.strip() for l in lines]:
        raise RuntimeError("上游结构异常：找不到 [Rule]")

    out = []
    section = None
    released = []
    script_patched = 0

    header_done = False
    for raw in lines:
        line = raw.rstrip()
        s = line.strip()

        if s.startswith("[") and s.endswith("]"):
            if not header_done:
                out.extend(build_header(info))
                header_done = True
            section = s
            out.append(s)
            if s == "[Rule]":
                out.append("# ==== 本仓库追加：AI 小团 / 广告投送 ====")
                out.extend(EXTRA_RULES)
            continue

        if section is None:
            continue  # 上游头部丢掉，稍后统一生成

        if section == "[Rule]":
            if s.startswith("IP-CIDR,") and s.split(",")[1].strip().startswith(MEITUAN_IP_PREFIXES):
                released.append(line)
                out.append("# 已放行（美团网关 IP，拦了会伤正常流量）： " + line)
            elif is_released_rule(line):
                released.append(line)
                out.append("# 已放行： " + line)
            else:
                out.append(line)
        elif section == "[MITM]":
            if s.lower().startswith("hostname"):
                continue
            out.append(line)
        elif section == "[Script]":
            if any(h in line.replace("\\", "") for h in DROP_SCRIPT_HOSTS):
                released.append(line)
                out.append("# 已停用（会拖慢启动）： " + line)
                continue
            if s and not s.startswith("#") and "script-update-interval" not in s:
                line = line + ",script-update-interval=86400"
                script_patched += 1
            out.append(line)
        else:
            out.append(line)

    if not header_done:
        out = build_header(info) + out

    # [MITM] 段补齐（上游没有该段时）
    text_out = "\n".join(out)
    if "[MITM]" not in text_out:
        text_out += "\n\n[MITM]\n"
    # 把 hostname 插到 [MITM] 段开头
    parts = text_out.split("\n")
    idx = next(i for i, l in enumerate(parts) if l.strip() == "[MITM]")
    parts.insert(idx + 1, "hostname = %APPEND% " + ", ".join(MITM_HOSTS))
    text_out = "\n".join(parts)
    text_out = re.sub(r"\n{3,}", "\n\n", text_out).rstrip() + "\n"

    return text_out, info, released, script_patched


def build_header(info):
    up = []
    if info["version"]:
        up.append("v" + info["version"])
    if info["updated"]:
        up.append(info["updated"])
    upstr = " / ".join(up) or "未知版本"
    return [
        "#!name=" + MODULE_NAME,
        "#!desc=自动跟随 muktsoen/SurgeRules（当前 %s）：去广告与界面净化全保留，"
        "仅放行 httpdns*.meituan.com 与 mquic（避免启动卡顿），MITM 收窄到 5 个域" % upstr,
        "#!author=上游 TG@ZenMoFiShi（muktsoen 转换）；本仓库自动改写",
        "#!homepage=https://github.com/muktsoen/SurgeRules",
        "# 自动生成，请勿手改 —— 改动请提到 meituan/sync.py",
        "",
    ]


def self_check(text):
    """上线前自检：确认本仓库的改动没有被上游“打回原形”。

    返回问题列表；非空时调用方拒绝写入文件，让 Actions 变红，人能看到。
    """
    problems = []
    in_rule = False
    in_script = False
    for raw in text.splitlines():
        s = raw.strip()
        if s.startswith("[") and s.endswith("]"):
            in_rule = s == "[Rule]"
            in_script = s == "[Script]"
            continue
        if not s or s.startswith("#"):
            continue
        if in_rule and is_released_rule(s):
            problems.append("仍有生效的美团 HTTPDNS 拦截：%s" % s)
        if in_script and any(h in s.replace("\\", "") for h in DROP_SCRIPT_HOSTS):
            problems.append("仍有生效的 assistify 脚本：%s" % s[:90])
        if s.startswith("IP-CIDR,") and s.split(",")[1].strip().startswith(MEITUAN_IP_PREFIXES):
            problems.append("仍有生效的美团网关 IP 拦截：%s" % s)

    m = re.search(r"^hostname\s*=\s*%APPEND%\s*(.+)$", text, re.M)
    got = [x.strip() for x in m.group(1).split(",")] if m else []
    if got != MITM_HOSTS:
        problems.append("MITM 名单与预期不一致：%s" % got)

    for r in EXTRA_RULES:
        if r not in text:
            problems.append("缺少本仓库追加规则：%s" % r)

    for sec in ("[Rule]", "[Script]", "[MITM]"):
        if sec not in text:
            problems.append("缺少段落 %s" % sec)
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
        result, info, released, patched = transform(text)
    except Exception as e:  # noqa: BLE001
        log("转型失败，保持现有模块不动：%s" % e)
        return 0

    if len(released) < 5:
        log("警告：只识别到 %d 条待放行规则，上游结构可能变了，但仍按规则生成" % len(released))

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
        log("已更新 %s" % os.path.relpath(MODULE_PATH, ROOT))
    else:
        log("模块无变化")

    state = {
        "upstream_url": UPSTREAM_URL,
        "upstream_name": info["name"],
        "upstream_version": info["version"],
        "upstream_updated": info["updated"],
        "synced_at": "",
        "released_rules": released,
        "scripts_patched": patched,
        "module_lines": len(result.splitlines()),
    }
    # 只有「实质内容」变了才落盘，避免每 6 小时只因为 synced_at 就刷一条提交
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
    log("放行 %d 条规则，补 %d 条脚本参数，共 %d 行" % (len(released), patched, len(result.splitlines())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
