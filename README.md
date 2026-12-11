# surge-modules

Surge 模块与脚本合集。

## 目录

| 目录 | 内容 |
|---|---|
| [`surge-new`](https://github.com/Yjwj205/surge-new) | 可莉 Loon 插件转换的 Surge 模块 · jq 重写版（原版已转私有） |
| [`checkin/`](checkin/README.md) | iKuuu 每日签到、NodeSeek 签到增强版（Loon 签到插件转 Surge） |
| [`policy-switcher/`](policy-switcher/README.md) | 定时切换策略·准点：两条准点 cron 切换 select 策略组（Loon `policy-exact.plugin` 移植） |
| [`surge-metrics/`](surge-metrics/README.md) | Surge Metrics：Scripting 小组件（运行指标 + 运行模式 / 全局策略控制） |
| [`scripting/ikuuu-capture-widget/`](scripting/ikuuu-capture-widget/README.md) | iKuuu / NodeSeek 抓 CK 开关：Scripting 小组件（运行时切换 Cookie 抓取） |
| [`fktg/`](fktg/README.md) | Fuck Telegram bad IPs：`[Host]` 把 TG 坏 IP 映射到多个好 IP（多目标合并版） |
| [`kill-active-requests/`](kill-active-requests/README.md) | 打断请求 v2：面板/URL/cron/网络变化打断活跃请求，省电 + 低耗时 + 结果可验证 |
| [`chinamobile/`](chinamobile/README.md) | 中国移动 App 去广告（Loon `ChinaMobile.lpx` 移植；27 个开关用 `1`/`0` 控制） |
| [`jdpure/`](jdpure/README.md) | 京东去广告与界面极致精简：镜像 Hey-sayiwanna 的 `JDPure.sgmodule`，脚本自托管、自动跟随上游 |
| [`pcdn-block/`](pcdn-block/README.md) | PCDN 拦截：DuoJLa `PCDN-Block.list` 转 Surge（78 条，规则集 / 模块两种用法） |
| [`meituan/`](meituan/README.md) | 美团 App 净化版：上游去广告规则 + 放行 HTTPDNS/QUIC、MITM 收窄（减少启动卡顿） |
| [`httpdns/`](httpdns/README.md) | HTTPDNS 拦截器·放行美团自用副本：基线对齐本机 157 条生效规则，仅把美团 HTTPDNS 改为放行 |
| 根目录 | 网络状态面板等自用模块（`net-status.*`） |

## surge-new（可莉插件转换模块）

- 275 个 `.sgmodule`，由可莉 Loon 插件转换，jq 已全部等价重写
- 脚本已本地化，不依赖 kelee.one
- 安装：`https://raw.githubusercontent.com/Yjwj205/surge-new/main/modules/<文件名>.sgmodule`

原版归档已转私有，改写版见 [surge-new](https://github.com/Yjwj205/surge-new)。

## policy-switcher/ 模块

定时切换策略·准点：占位默认 09:00 → B、19:00 → C（装好后改成自己的节点），基于 `$surge.setSelectGroupPolicy()`（老版本回退 HTTP API），
两条准点 cron，不轮询；切换前判重、切换后复核。

安装：`https://raw.githubusercontent.com/Yjwj205/surge-modules/main/policy-switcher/policy-switcher.sgmodule`

详见 [policy-switcher/README.md](policy-switcher/README.md)。

## surge-metrics/ 小组件

Scripting App 的 Surge iOS 小组件：累计流量、内存、活跃请求、DNS 缓存、运行时长，外加运行模式切换
（规则 / 全局 / 直连）与全局模式下的节点 / 策略组选择。

安装：`https://raw.githubusercontent.com/Yjwj205/surge-modules/main/surge-metrics/Surge-Metrics.scripting`

详见 [surge-metrics/README.md](surge-metrics/README.md)。

## scripting/ikuuu-capture-widget/ 小组件

Scripting App 的签到抓 CK 开关：主屏小组件一键开启 / 关闭 iKuuu 与 NodeSeek 的 Cookie 抓取，
并显示已存 CK 剩余天数。底层分别写入 Surge 的 `ikuuu_capture_switch` 与 `ns_capture_switch`（on/off），
覆盖模块参数 `capture` / `ENABLE_CAPTURE`；未设置时跟随模块参数。

安装：`https://raw.githubusercontent.com/Yjwj205/surge-modules/main/scripting/iKuuu-Capture-1.1.1.scripting`

详见 [scripting/ikuuu-capture-widget/README.md](scripting/ikuuu-capture-widget/README.md)。

## kill-active-requests/ 模块

打断 Surge 活跃请求的 v2 重写：默认按 id 精确打断（只发 1 次列表请求 + 并发 kill），
需要断 TCP 长连接时再开 `HARD=1`（切出站，中间态不会出现 `direct`，失败可自愈）。
实测调用次数：面板点击 1 次 GET（原版 2 次 GET + 5 次 POST）、cron 未配置规则 0 次调用。

安装：`https://raw.githubusercontent.com/Yjwj205/surge-modules/main/kill-active-requests/Kill-Active-Requests.sgmodule`

详见 [kill-active-requests/README.md](kill-active-requests/README.md)。

## fktg/ 模块

把 Telegram 的垃圾 IP 映射到多个好 IP（`.147 / .201 / .180`，都是新加坡 DC5）。

**多目标时 Surge 怎么挑，文档只写了一部分**：`[Host]` 多地址在「域名命中映射 → 走代理」
这条路径上是随机取一个（官方原话 *If the record has multiple addresses, one is chosen at random.*）；
Telegram 这种 **IP→IP 直连映射**文档没描述，也找不到「并发择优」的开关。
实测方法见子目录 README。

安装：`https://raw.githubusercontent.com/Yjwj205/surge-modules/main/fktg/FKTG.sgmodule`

详见 [fktg/README.md](fktg/README.md)。

## pcdn-block/ 规则集

阻断 PCDN（偷跑上传 / 薅家宽带宽）的调度与上报域名，78 条，来自 [DuoJLa/Loon](https://github.com/DuoJLa/Loon) 的 `pcdn-block/PCDN-Block.list`。

规则集（推荐，可换策略）：

```
RULE-SET,https://raw.githubusercontent.com/Yjwj205/surge-modules/main/pcdn-block/PCDN-Block.list,REJECT
```

模块版会把同样的规则插入到规则列表顶部，策略固定 `REJECT`：

`https://raw.githubusercontent.com/Yjwj205/surge-modules/main/pcdn-block/PCDN-Block.sgmodule`

详见 [pcdn-block/README.md](pcdn-block/README.md)。
