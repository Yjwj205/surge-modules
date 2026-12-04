#!/usr/bin/env python3
"""Loon 的 PCDN-Block.list -> Surge 规则集 + Surge 模块。

用法（在本目录下执行）：
    curl -sL https://raw.githubusercontent.com/DuoJLa/Loon/main/pcdn-block/PCDN-Block.list -o pcdn.list
    python3 gen.py
"""
import os
import sys

SRC = "pcdn.list"
UPSTREAM = "https://raw.githubusercontent.com/DuoJLa/Loon/main/pcdn-block/PCDN-Block.list"
LIST_URL = "https://raw.githubusercontent.com/Yjwj205/surge-modules/main/pcdn-block/PCDN-Block.list"

if not os.path.exists(SRC):
    sys.exit("missing pcdn.list, download it first (see docstring)")

rules, seen = [], set()
for line in open(SRC, encoding="utf-8-sig"):
    s = line.strip()
    if not s or s.startswith("#"):
        continue
    parts = [p.strip() for p in s.split(",")]
    rtype, domain = parts[0].upper(), parts[1].lower()
    if rtype not in ("DOMAIN", "DOMAIN-SUFFIX", "DOMAIN-KEYWORD"):
        continue
    if rtype != "DOMAIN-KEYWORD" and domain.endswith("."):
        domain = domain[:-1]
    if (rtype, domain) in seen:
        continue
    seen.add((rtype, domain))
    rules.append((rtype, domain))

n = len(rules)
n_suffix = sum(1 for t, _ in rules if t == "DOMAIN-SUFFIX")
n_domain = sum(1 for t, _ in rules if t == "DOMAIN")
n_kw = sum(1 for t, _ in rules if t == "DOMAIN-KEYWORD")

lines = [
    "# PCDN Block - Surge Rule Set",
    "# %d rules (%d DOMAIN-SUFFIX / %d DOMAIN / %d DOMAIN-KEYWORD)" % (n, n_suffix, n_domain, n_kw),
    "# Converted from: " + UPSTREAM,
    "# Usage: RULE-SET,%s,REJECT" % LIST_URL,
    "# Rules here carry no policy on purpose (Surge external rule set format).",
    "",
]
lines += ["%s,%s" % (t, d) for t, d in rules]
open("PCDN-Block.list", "w", encoding="utf-8").write("\n".join(lines) + "\n")

mod = [
    "#!name=PCDN 拦截",
    "#!desc=阻断 PCDN 薅上传/偷跑带宽的域名（%d 条，来自 DuoJLa/Loon 的 PCDN-Block 列表）。规则会插入在规则列表顶部，策略为 REJECT。" % n,
    "",
    "[Rule]",
]
mod += ["%s,%s,REJECT" % (t, d) for t, d in rules]
open("PCDN-Block.sgmodule", "w", encoding="utf-8").write("\n".join(mod) + "\n")

print("rules: %d (suffix %d / domain %d / keyword %d)" % (n, n_suffix, n_domain, n_kw))
