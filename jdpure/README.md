# JDPure · Surge 镜像（自动跟随上游）

> 上游作者：[Hey-sayiwanna/Surge-Modules](https://github.com/Hey-sayiwanna/Surge-Modules) ·
> 本仓库只做镜像与自托管，**功能逻辑一个字没改**。

## 安装

```
https://raw.githubusercontent.com/Yjwj205/surge-modules/main/jdpure/JDPure.sgmodule
```

Surge → 首页 → 模块 → 安装新模块 → 粘贴地址。需要 Surge iOS 5.x / Mac 5.x（用到 `#!arguments`、`{{{$参数}}}`）。

## 为什么镜像

上游仓库一旦改名、转私有或删除，装着的模块还能装、脚本还能跑：模块和脚本都在本仓库，
`script-path` 已改成这里的 raw 地址，不再依赖上游存活。

## 文件

| 文件 | 说明 |
| --- | --- |
| `JDPure.sgmodule` | **生成文件**。上游模块原文，只把 `script-path` 换成本仓库地址并追加 `?v=版本-哈希` |
| `JDPure.v17.js` | 上游脚本原文，逐字节镜像（不打补丁） |
| `sync.py` | 同步脚本：取上游 → 镜像脚本 → 改写 `script-path` → 自检 → 写 `upstream.json` / `report.md` |
| `upstream.json` | 上次同步的上游 commit、版本、SHA-256 |
| `report.md` | 上次同步的报告 |

## 跟随上游

GitHub Actions **每 3 小时**检查一次上游（`.github/workflows/sync-jdpure.yml`，也可以在 Actions 页手动 Run workflow）；另有一台同步机每天 07:47 / 19:47 兜底，Actions 挂了也不至于停更：

1. `git clone --depth 1` 上游（失败再退回 raw，再失败就保持现状不动）
2. 把模块里引用的每个 `script-path` 脚本镜像到本目录（文件名跟着上游走，v17 → v18 自动换）
3. 改写 `script-path=https://raw.githubusercontent.com/Yjwj205/surge-modules/main/jdpure/<脚本>?v=<版本>-<哈希前8位>`
   —— `?v=` 同时破 GitHub raw 的 5 分钟缓存和 Surge 的脚本缓存
4. 校验所有 `script-path` 都指向本仓库后提交

手动跑（在仓库根目录）：

```bash
python3 jdpure/sync.py
```

只依赖 Python 3 标准库。本地调试可以 `JDPURE_LOCAL=/path/to/upstream-files python3 jdpure/sync.py`。

## 和上游的差异

只有三类，其余逐字节一致：

1. `script-path` 指向本仓库（带 `?v=`）
2. 新增 `upstream.json` / `report.md` / `sync.py` / `README.md`
3. 无——模块正文（`#!` 元数据、`[Rule]`、`[Header Rewrite]`、`[Map Local]`、`[Script]` 参数、`[MITM]`）完全保留上游原文

想确认没被动过手脚：把本目录 `JDPure.sgmodule` 里的 `script-path=` 后半段换回上游地址，和上游原文 diff，应当只剩 `?v=` 那一处。

## 相关

Loon 版（源码级转换，同样的三开关、同样的规则/复写/脚本语义）：
[loon-modules/jdpure](https://github.com/Yjwj205/loon-modules/tree/main/jdpure)
