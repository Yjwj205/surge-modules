# 签到模块（iKuuu / NodeSeek）

两个 Loon 签到插件转成的 Surge 模块，脚本已适配 Surge 运行时。

## 安装

| 模块 | 地址 |
|---|---|
| iKuuu 每日签到 | `https://raw.githubusercontent.com/Yjwj205/surge-modules/main/checkin/modules/ikuuu-checkin.sgmodule` |
| NodeSeek 签到增强版 | `https://raw.githubusercontent.com/Yjwj205/surge-modules/main/checkin/modules/nodeseek-checkin.sgmodule` |

Surge → 首页「模块」→ 安装新模块 → 粘贴地址。装完在模块参数里填具体配置。

---

## 信息面板（策略组页）

两个模块各带一张信息面板，点卡片右上角的刷新按钮就执行一次：**照常发通知**，结果同时画在卡片上。

| 面板 | 图标 | 说明 |
|---|---|---|
| 🌸 iKuuu 签到 | `sparkles` · `#FF7AC6`（樱粉） | 立即签到，显示 msg / 剩余流量 / CK 剩余 |
| ⛩️ NodeSeek 签到 | `checkmark.seal.fill` · `#34D399`（青绿） | 立即签到；失败时图标转红 `#FF6B6B` |

Surge 的面板图标**只支持 SF Symbol，不能放图片**，所以「二次元感」是用标题里的 emoji + 粉/紫/青配色做的；想换风格直接改模块 `[Panel]` 里的 `title` / `icon` / `icon-color` 即可（`icon` 必须是有效 SF Symbol 名）。

---

## iKuuu 每日签到

| 参数 | 默认 | 说明 |
|---|---|---|
| `cookie` | 空 | 手动粘贴完整 Cookie，留空则用自动抓取保存的值 |
| `capture` | `true` | Cookie 抓取开关，抓完可改 `false` |
| `notify` | `true` | 签到结果、抓取与到期提醒通知 |
| `expireInfo` | `true` | 签到通知里显示 CK 剩余天数（读 Cookie 里的 `expire_in`）；关掉只保留「剩余 ≤2 天」的到期提醒 |
| `requestNode` | 空 | 填 Surge 里已有的策略组/策略名（如 `节点选择`、`DIRECT`），留空跟随规则；偶发证书错误时用它固定节点排查 |
| `autoDismiss` | `false` | 通知自动消失（Surge 内置约 10 秒，时长不可调）；`false` 为常驻通知中心。需 Surge iOS 5.11.0+ / Mac 5.7.0+ |
| `parallel` | `false` | 先读流量再签到：`true` 时先 `GET /user` 拿到页面读数，再发签到，剩余流量 = 页面读数 + 今日赠送（显示为 ≈）。`false` 则签到后再读，数字就是官网口径 |
| `cronExpr` | `0 8 * * *` | 5 段 cron，默认每天 08:00 |

> 通知自动消失是 Surge 的内置能力（`auto-dismiss` 为布尔开关，官方固定约 10 秒后删除，不支持自定义时长），脚本发完通知就结束，不会常驻计时。

> **耗时显示（Surge 版）**：签到通知 / 面板的**标题右侧**带 ` · X ms`（如 `iKuuu 签到 · 659 ms`，从脚本启动算到发通知），日志里仍是 `⏱ 耗时 X ms`；请求失败重试时这个数会包含重试等待。

**首次使用**（二选一）：
1. 保持 `capture=true` → Safari 打开 `https://ikuuu.org` 登录一次 → 抓取成功后可在模块参数里把 `capture` 改成 `false`；
2. 或在 `cookie` 参数里直接粘贴（支持带 `Cookie:` 前缀）。

抓取有两条路径：已登录状态下访问任意 ikuuu 页面（请求头 Cookie），以及登录瞬间的响应 `Set-Cookie`。抓不到时会提示原因（10 分钟限一次）。

> **运行时抓取开关（2026-12-09+）**：抓取脚本额外读取 Surge `$persistentStore` 的 `ikuuu_capture_switch`：
> `on` 强制抓取、`off` 强制关闭、未设置则跟随模块参数 `capture`。
> 模块参数 `capture=false` 时，运行时 `on` 仍可覆盖。
> 配套 Scripting 小组件 [iKuuu 抓 CK 开关](../scripting/ikuuu-capture-widget/README.md) 可一键切换，不必改模块参数；
> 需要先把模块更新到 2026-12-09 版（抓取脚本地址带 `?v=20261209`）。

**手动签到**：策略组页有「iKuuu 签到」信息面板（模块里的 `[Panel]`），点卡片右上角的刷新按钮就执行一次：结果同时画在卡片上并照常发通知（把 `notify` 关掉则只画卡片）；也可以在 Surge「脚本」里长按 `iKuuu-CheckinManual` 运行。

### 与 Loon 版同步的内容

脚本与 [Loon 版 `ikuuu-checkin.js`](https://github.com/Yjwj205/loon-modules) 是同一个文件（双运行时），所以以下行为两边一致：

- 通知内容：服务器 `msg` + 剩余流量 + `CK 剩余：N 天（到期时间）`
- **`parallel`（先读流量再签到）**：打开后先读完流量页再发签到，页面必然早于赠送落库，`≈ 页面 + 赠送` 才成立；
  默认关着就是签到后再读一次的官网口径
- 每次运行的日志都会打 `Cookie 到期 YYYY-MM-DD HH:mm（剩 X 天）`；抓取 Cookie 成功的通知会写「剩余有效：X 天」
- 流量页解析走字节级定位（只解码「剩余流量」附近的一小段），不再整页 base64 解码
- Cookie 里带 `expire_in` 且剩余 ≤ 2 天时，单独推一条「iKuuu Cookie 即将过期」（同一张票每天最多一次，换登录会重新计）
- 请求失败（含偶发证书错误）自动重试 3 次，1.5s 间隔
- 登录页 / `code 10001` 等返回的分类（签到成功 / 今日已签到 / Cookie 已失效 / 签到失败）
- `requestNode`：Loon 下是 `$httpClient` 的 `node`，Surge 下映射为 `policy`

---

## NodeSeek 签到增强版

原版作者：Roddy-D（[Loon 插件](https://github.com/Roddy-D/Loon_plugins)）

| 参数 | 默认 | 说明 |
|---|---|---|
| `CRON_TIME` | `1 0 * * *` | 签到执行时间（5 段 cron） |
| `ENABLE_CAPTURE` | `true` | 抓取开关：打开后访问 NodeSeek 页面自动抓 Cookie |
| `NS_COOKIE` | 空 | Cookie，抓取后自动保存在本地，也可手动粘贴 |
| `RANDOM_REWARD` | `false` | 随机奖励模式 |
| `requestNode` | 空 | 签到请求走的策略：填 Surge 里已有的策略组/策略名（如 `自建合集`、`兜底组`、`DIRECT`），`none` 或留空跟随规则；签到偶发超时/被 Cloudflare 拦时用它固定节点排查 |
| `autoDismiss` | `false` | 通知自动消失（Surge 内置约 10 秒，时长不可调）；`false` 为常驻通知中心。需 Surge iOS 5.11.0+ / Mac 5.7.0+ |

**首次使用**：保持 `ENABLE_CAPTURE=true` → Safari 打开 `https://www.nodeseek.com` 并登录，触发一次 `getInfo` 请求即可自动保存 Cookie，之后可关闭抓取。

> **运行时抓取开关（2026-12-09+）**：抓取脚本额外读取 Surge `$persistentStore` 的 `ns_capture_switch`：
> `on` 强制抓取、`off` 强制关闭、未设置则跟随模块参数 `ENABLE_CAPTURE`。
> 模块参数为 `false` 时，运行时 `on` 仍可覆盖。
> 配套 Scripting 小组件 [签到抓 CK 开关](../scripting/ikuuu-capture-widget/README.md) 可一键切换；
> 需要先把模块更新到 2026-12-11 版（脚本地址带 `?v=20261211`）。

> 重复签到说明：NodeSeek 对当天已签到会返回 **HTTP 500 +「今天已完成签到，请勿重复操作」**。脚本已把这种情况识别为「✅ 今日已签到」，不再报错。

> **超时与重试**：签到请求显式带 `timeout: 20`（Surge `$httpClient` 默认只有 5~10 秒），网络层失败时最多再重试 2 次、间隔 3 秒。NodeSeek 高峰期偶尔「服务端已签到成功、响应迟迟不回」，旧版会直接报 `HTTP request timeout`；现在会重试，重试若撞上当天已签到也会按「✅ 今日已签到」处理。两个定时脚本的 `timeout` 同步放宽到 120 秒以容纳重试。

**手动签到**：策略组页有「⛩️ NodeSeek 签到」信息面板（模块里的 `[Panel]`），点卡片右上角的刷新按钮即执行一次：照常发本地通知，结果同时画在卡片上；也可以在 Surge「脚本」里长按 `NodeSeek-CheckinManual` 运行。

> **耗时显示**：签到结果的通知 / 面板**标题右侧**带 ` · X ms`（如 `NS活动签到 · 524 ms`、面板 `⛩️ NodeSeek 签到 · 524 ms`，脚本启动 → 发通知），日志里仍是 `⏱ 耗时 X ms`；抓 Cookie 的提示不带。请求失败重试时这个数会包含重试等待。

---

## 与 Loon 版的差异（转换时改了什么）

| 项 | Loon | Surge 版处理 |
|---|---|---|
| 参数传递 | `[Argument]` + `$argument` 对象 | 模块 `#!arguments` + `argument="k=v&k2=v2"`，脚本内自行解析（两个脚本都已加解析函数） |
| 开关控制 | `with enable=${capture}` | Surge 无脚本级开关 → 改为把 `capture` 传入脚本，由脚本自行短路 |
| 定时 | `cron ${cronExpr}` | `type=cron, cronexp="{{{cronExpr}}}"`，附 `wake-system=1` |
| 手动执行 | `generic`（Loon 内有运行入口） | `type=generic` + `[Panel]` 信息面板：策略组页点刷新即执行，也能在脚本列表单跑 |
| 抓取 | `http-request` 脚本 | `type=http-request`，`max-size=-1` |
| 节点指定 | `options.node`（Loon 专有） | Surge 用 `options.policy`（策略组/策略名），两边的参数名都叫 `requestNode` |
| MitM | `[Mitm] hostname=` | `[MITM] hostname = %APPEND%`，只追加 |

## 已知限制

- **参数默认值写法**：Surge 有两条硬性规则 —— ① `name:`（冒号后为空）会直接拒绝安装；② 参数一旦被 `{{{占位符}}}` 引用，就必须有值，否则启用时报 `The value of argument "x" is not found`。所以可留空的参数统一用哨兵默认值 `none`，脚本里会把 `none` 当作空串处理。**看到参数显示 `none` 就是“未设置”的意思**，不用手动改。

- **Cron 与后台**：Surge iOS 打开「始终运行」后会常驻后台，`type=cron` 能按时触发；该开关关闭时，系统可能挂起 Surge，定时脚本只能等下次唤醒时补跑一次。开「始终运行」会略增耗电，按需取舍。
- **Cookie 里的特殊字符**：`argument` 用 `&` 分隔参数，Cookie 若含 `&` 会被截断（v2board / NodeSeek 的 Cookie 通常是 `a=b; c=d`，不含 `&`）。真遇到可在脚本里改用手动本地存储。
- **`wake-system=1`**：允许 Surge 唤醒系统执行，耗电略增，可自行删掉该参数。
- 两个模块都会走 MitM，需在 Surge 里启用 MitM 并安装/信任证书。
- **脚本引擎**：模块所有脚本行都显式写了 `engine=jsc`。Surge 的 `engine` 默认是 `auto`，在 iOS 上**总是优先用 WebView**，每次运行都要拉一个独立 WebView 进程，初始化开销明显，简单的签到脚本会白白多花几百毫秒；JSC 引擎初始化快、调用延迟低，官方也建议「小型、频繁调用的简单脚本用 JSC」。这三条脚本都没用到 TextDecoder / crypto / fetch 等 WebAPI，可以安全用 JSC。若哪天脚本里引入 WebAPI，记得把对应行的 `engine=jsc` 改回 `engine=webview`。

## 运行时长参考（手机实测网络部分）

| 目标 | 单次新连接 | 说明 |
|---|---|---|
| www.nodeseek.com | ~85–150 ms | Cloudflare 边缘 |
| ikuuu.org | ~185 ms（冷启动 ~570 ms） | 无缓存时首个请求偏慢 |
| wb 面板（荃湾） | ~130 ms | 香港机房 |

结论：脚本本身的 JSON/HTML 解析只有几毫秒，运行时长主要由「引擎初始化 + 网络往返」构成。想再压缩只能减少请求数（NS 已只发一次签到请求，TG 推送也已移除）。

## 校验

- 模块结构通过语法校验（段落 / 脚本行 / 正则 / 参数完整性）
- 三个脚本 `node --check` 通过，并在模拟 Surge 运行时中实际执行：
  - iKuuu 签到（cron）：正常解析参数、发请求、`$done({content})`
  - iKuuu Cookie 抓取：`capture=false` 时正确短路、无请求
  - NodeSeek 抓取 / 签到两条路径均正常执行
- `node test-ikuuu-surge.js`（54 条断言）：字符串参数解析、`none` 哨兵、`notify=false` 静默、
  `requestNode → policy`、秒级超时、`auto-cookie=false`、CK 剩余天数、≤2 天到期提醒与当日去重、
  已过期、TLS 报错、登录页判定、重复签到识别、信息面板（照常通知 + emoji 标题 / icon）、
  先读模式（先 GET 再 POST、加法显示、流量页失败仍照常签到）、抓取通知里的剩余有效期
- `node test-ns-surge.js`（24 条断言，含超时重试）：NodeSeek 面板签到成功 / 今日已签到 / 500 / 无 Cookie
  四种结果的通知与卡片配色，以及非面板触发时 `$done({})` 不受影响
