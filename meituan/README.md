# 美团 App 净化版

上游：[muktsoen/SurgeRules · MT.sgmodule](https://github.com/muktsoen/SurgeRules/blob/main/MT.sgmodule)（由 `ZenmoFeiShi/Qx` 的 `MT.snippet` 自动转换）

安装：`https://raw.githubusercontent.com/Yjwj205/surge-modules/main/meituan/meituan-lite.sgmodule`

## 自动跟随上游

`sync.py` 每 6 小时（`.github/workflows/sync-meituan.yml`，`37 */6 * * *`）拉一次上游 `MT.sgmodule`，按下面的「减法」重新生成模块并提交；上游不可达或结构变化就保持现有文件不动。

- 想改行为：改 `sync.py`（不是直接改 `.sgmodule`，它是自动生成的，会被覆盖）
- 手动跑一次：`python3 meituan/sync.py`（本地可加 `MEITUAN_LOCAL=<文件路径>` 用本地副本测试）
- 当前同步状态：`upstream.json`（版本号、上游更新时间、被放行的规则清单）

Surge 里模块是按 URL 追踪的，所以上游版本号变了也不用重新安装——刷新模块/等自动更新即可，模块名保持「美团App 净化版（自用）」不变。

## 改了什么

去广告、界面净化（首页视频/小团 tab、个人中心交叉推荐、搜索热词、开屏图、购物车 banner）全部保留，只动了三处：

| 项目 | 上游 | 本版 | 原因 |
|---|---|---|---|
| `httpdns*.meituan.com` 6 条 REJECT | 拦截 | 注释掉 | 拦截后美团拿不到预解析 IP，每个域名都要现走一遍 DoH（实测冷查 67–85ms／个），且部分域名被解析到外省节点后连接被 RST，触发重试 |
| `DOMAIN-WILDCARD,mquic-*.meituan.com` | 拦截 | 注释掉 | 阻断 QUIC 后 App 要先握手失败再回退 TCP，弱网多一个来回 |
| 23 条美团/点评自有网段的 `IP-CIDR … REJECT` | 拦截 | 放行 | `202.90.*`、`203.76.217.*`、`103.202.146.*`（上海联通 AS17621，点评主网段，`m.dianping.com → 202.90.108.5`）、`101.50.8.*`、`103.63.160.*`、`103.37.15*`（美团网关）既跑广告也跑正常接口；App 拿 HTTPDNS 的 IP 后**按 IP 直连**，按 IP 拦会打死正常请求（实证：评价页打开瞬间 8 条 `TCP 202.90.110.46/202.90.108.13:443` 全被 REJECT，评论一片空白）。仍保留 7 条云上广告 IP + 4 条 IPv6 |
| `[MITM]` hostname | 7 个域（含 httpdns） | 4 个域 | httpdns 本来就被拦，留在 MITM 里只是白解密 |
| `MT-6`（assistify 的 Horn 配置） | 启用 | 停用 | 该域 MITM 后客户端握手完就挂 20+ 秒（`MITM failed … certificate pinning`），整场启动一起卡住；省的是「AI 技能位」这种小东西，不值 |
| `assistify.meituan.com` | 无 | **REJECT** | 不让它拿 Horn 配置，AI 小团/技能位就不下发；REJECT 是立刻 RST，不像 MITM 那样空挂 20 秒 |
| `mads.meituan.com` | 放行 | **REJECT** | 美团广告投送服务，首页/外卖的推荐位广告由它下发（约 6KB/次）。若发现券或推荐位异常，把 `EXTRA_RULES` 里这行删掉再同步 |

另外给 8 条脚本补了 `script-update-interval=86400`。

## 注意

- 想恢复上游行为：把对应行行首的 `#` 去掉即可
- **单靠本模块放不开美团 HTTPDNS**：`HTTPDNS拦截器` 里还有 3 条显式的 `DOMAIN,httpdns*.meituan.com,REJECT` 和 `DOMAIN-KEYWORD,httpdns,REJECT`，需要配套用 [`../httpdns/httpdns-blocker-lite.sgmodule`](../httpdns/httpdns-blocker-lite.sgmodule)，并停用原版 `HTTPDNS拦截器`
- 安装本模块后请停用原版 `美团App 12.67.403`，否则旧模块的 httpdns 拦截仍然生效

## 实测依据

2026-12-11 20:21 手机（贵阳电信）Surge 日志：

```
20:21:33  9 次连接 httpdnsmultiapivip.meituan.com → REJECT
DNS  mrn.meituan.net 78.7ms / p0 75.9ms / p1 74.2ms / lx0 67.3ms / h 74.9ms
h.meituan.com     → 101.50.8.134 (北京电信)  → Connection reset
lx0.meituan.com   → 101.236.69.71 (北京联通) → Connection reset
p14.d.meituan.net → 101.236.9.23  (北京联通) → Connection reset
```

本机正确节点是贵州电信 `119.0.64.x / 111.124.192.x`。
