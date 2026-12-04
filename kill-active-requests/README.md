# 打断请求 v2（Surge）

按需打断 Surge 的活跃请求。相比 [xream/scripts](https://github.com/xream/scripts/tree/main/surge/modules/kill-active-requests) 版本，这一版只做三件事：

1. **省电**：不轮询、能不发请求就不发、默认不走 WebView；
2. **低耗时**：一次取列表 + 并发打断，路径上用最短的调用序列；
3. **结果可信**：返回「匹配 / 成功 / 失败 / 耗时 / 是否杀完」，可预演、可复查，不再静默地"看起来成功了"。

```
https://raw.githubusercontent.com/Yjwj205/surge-modules/main/kill-active-requests/Kill-Active-Requests.sgmodule
```

> 模块名沿用 `打断请求`，可以直接覆盖安装，不会产生两个模块。

---

## 1. 四个入口

| 入口 | 触发方式 | 默认行为 |
| --- | --- | --- |
| 面板 | 点一下面板 | 打断**全部**活跃请求（可用 `PANEL_TAP=refresh` 改成只刷新，`PANEL_RULE` 限定范围） |
| 请求 | 访问 `http://kill-active-requests.com/` | 打开一个控制页：列出匹配项、单条打断、预演 |
| 定时 | cron，默认 `#` 关闭 | 按 `CRON_RULE` 匹配后打断；**规则为空时一次 API 都不调用** |
| 网络变化 | `network-changed` | 网络指纹变化时打断（默认只杀 HTTP 请求，`EVENT_HARD=1` 才彻底重置） |

### 请求触发的 URL 形式

```
http://kill-active-requests.com/                         # 全部打断（浏览器打开是控制页）
http://kill-active-requests.com/?rule=RULE-SET%20Telegram # 只打断匹配 rule 的
http://kill-active-requests.com/?rule=host:*.googlevideo.com
http://kill-active-requests.com/?rule=ip:91.108.56      # 只打断 TG 这些 TCP 连接（需 API_KEY）          # host/process/device 支持 * 和 ? 通配
http://kill-active-requests.com/?id=123                  # 只杀这一条（零次列表请求）
http://kill-active-requests.com/?rule=...&dry=1           # 预演：只看匹配，不打断
http://kill-active-requests.com/?rule=...&json=1          # 返回 JSON（脚本/快捷指令用）
http://kill-active-requests.com/?rule=...&hard=1          # 本次强制彻底重置（覆盖模块 HARD）
http://kill-active-requests.com/?rule=...&hard=0          # 本次强制只按 id 杀
http://kill-active-requests.com/?rule=...&token=xxx       # 填了 TOKEN 后必须带
```

浏览器打开会返回 HTML 控制页（无障碍、无 JS、带每行的「打断」链接）；`curl` 这类 `Accept` 不是 `text/html` 的请求默认返回 JSON。

### 匹配语法

```
字段:表达式，多条用 ; 或换行分隔，! 取反
字段：rule（默认） host ip url method policy process device status id any
```

```ini
RULE-SET Telegram              # 等价于 rule:RULE-SET Telegram
host:*.googlevideo.com          # host/process/device 支持 * 和 ? 通配
url:/api/feed
method:POST;policy:HK
!host:*icloud*                 # 取反
/hls|mp4/i                     # 以 /.../flags 包裹按正则；否则按子串（忽略大小写）
```

> 用 `;` 而不是 `|` 做分隔，是为了不破坏正则里的 `|`。
> `host` / `process` / `device` 走通配符语义（`*` 任意串、`?` 单字符、其余按字面），比如 `host:*.googlevideo.com`；
> 其它字段含正则元字符时按正则，否则按子串；想强制正则就用 `/.../`。

`KEEP_RULE` 是保护名单，语法相同，命中任意一条就跳过（对所有入口生效）：

```ini
host:push.apple.com;host:*icloud*;rule:Surge
```

---

## 2. 为什么更省电 / 更快

| 场景 | 原版调用次数 | 本版调用次数 |
| --- | --- | --- |
| 面板自动刷新 | 1× GET | 1× GET |
| 面板点击打断 | 2× GET + 4~5× POST（每次切换出站都全局重路由） | 1× GET + ⌈N/8⌉× POST |
| 请求 `?rule=` | 1× GET + N× POST（串行） | 1× GET + ⌈N/8⌉× POST（并发 8） |
| 请求 `?id=` | 1× GET + 1× POST | 1× POST |
| cron 未配置规则 | 1× GET，且会掉进"网络变化"分支**全杀** | **0 次**，直接返回 |
| 网络变化（首次/无变化） | 1× GET + 全量硬杀 | 0 次（只写一次本地指纹） |
| 无匹配 | 仍然通知"打断 0" | 不通知、不打扰 |

其他省电点：

- `ENGINE` 默认 `jsc`，不拉起 WebView 进程（请求路径的延迟也更低）；
- cron 默认关闭、默认 `*/10`，`CRON_NOTIFY` 只在真的打断时才发通知；
- 默认不切出站、不 flush DNS（这两个都会让全部流量重新建连/重新解析）；
- 面板 `update-interval=5`，只在打开面板时取一次数据。

耗时上限也是可控的：每次 `$httpAPI` 都有独立超时（900ms / 2000ms），整体有预算（`TIMEOUT - 2` 秒），到点就停并标记 `partial`，不会卡到被 Surge 掐断。

---

## 3. 「结果是否理想」怎么保证

- **不假成功**：`/v1/requests/kill` 返回 `{error}` 会计入 `failed`，不再当成空列表；
- **可预演**：`?rule=...&dry=1` 只匹配不打断，先确认表达式对不对；
- **可复查**：`VERIFY=1` 打断后再取一次列表，返回 `after` / `remaining`；
- **单条精确**：控制页每行都有 `?id=` 链接，零次列表请求直接杀；
- **不杀自己**：触发请求本身永远排除，否则返回结果页的那条连接会被自己打断；
- **保护名单**：`KEEP_RULE` 防止把推送/同步类长连接一起清掉；
- **杀不完会说**：`partial: true` + `failed`，而不是显示"成功"。

返回 JSON 示例：

```json
{"killed":3,"matched":3,"failed":0,"skipped":0,"ms":18,"partial":false,"errors":[]}
```

`HARD=1` 时返回的是整机重置，语义不同（`killed` 记为匹配数）：

```json
{"killed":5,"matched":5,"failed":0,"ms":62,"partial":false}
```

---

## 4. HARD：什么时候需要「彻底重置」

按 id 打断只覆盖 Surge 能看到的 HTTP 请求，**断不掉 SSH / 游戏 / QUIC / 其它裸 TCP 长连接**。这类场景（切节点后老连接还挂在旧 IP 上）才需要 `HARD=1`：

- 切换出站模式让所有连接断一次，代价是全局短暂重路由；
- **中间态永不使用 `direct`**：`proxy→rule→proxy`、`rule→proxy→rule`，不会再出现"短暂直连"的泄漏窗口；
- `try/finally` + 还原后校验 + 失败重试一次；仍失败则留下自愈标记，下次 cron/事件/面板运行时自动恢复；
- `kar_lock` 互斥，cron/事件/面板同时触发不会互相踩；
- 只在 `FLUSH_DNS=1` 时才清 DNS 缓存。

默认 `HARD=0`（面板、请求、定时、网络变化都是）。网络变化想恢复原版"断网就全断"的行为，设 `EVENT_HARD=1`。

---

## 5. 修复的原版问题

1. `[Script]` 每行都有两个 `timeout=`（如 `timeout=120` 与 `timeout={{{TIMEOUT}}}`），cron 的 120s 预算随时可能被 10s 覆盖；
2. `CRON_RULE` 为空时不会走定时分支，而是掉进"网络变化"分支 → **没配规则反而全杀**；
3. 手动触发依赖 Fake IP：`kill-active-requests.com` 实测未注册（公共 DNS NXDOMAIN），没开 Fake IP 的用户这条链路是死的 → 增加 `[Host]` 映射到 `192.0.2.1`；
4. 触发接口零鉴权，任何人发个链接就能清空你的连接 → 可选 `TOKEN`；
5. 硬杀没有 `try/finally`，脚本超时会把出站模式永久留在 `direct`（泄漏）→ 加锁、还原、校验、自愈；
6. 硬杀会连触发请求自己一起杀，结果页经常加载失败 → 一律排除触发 host；
7. 超时 `$done` 在面板/cron/事件里也会武装，慢一点就把面板结果覆盖成 500 → 只在 `http-request` 武装，且 `$done` 只调用一次；
8. `$httpAPI` 的错误被当成空数组，面板永远显示"活跃 0" → 错误进面板/JSON；
9. 正则在循环里对每条请求重复编译，非法正则直接抛错 → 只编译一次，非法表达式单独返回；
10. 逐条串行打断，几十条就要几秒 → 并发 8，带预算；
11. 网络变化只看 `bssid`：Wi-Fi 换 Wi-Fi 不触发、Mac 网线不触发、事件连发不去抖 → 指纹化 + 3 秒去抖；
12. 面板点击直接全杀且无提示，参数还会被整个塞进面板字典 → 可切 `refresh`，面板只显示摘要。

---

## 6. 参数

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `PANEL_NAME` | `面板手动打断连接` | 面板名称，`#` 开头禁用 |
| `PANEL_TAP` | `kill` | `kill` / `refresh` |
| `PANEL_MODE` | `reset` | `reset`=不读列表，点击直接彻底重置（默认）；`stats`=显示活跃数（需 `$httpAPI`） |
| `PANEL_RULE` | `none` | 面板点击时的匹配表达式，`none`=全部 |
| `CRON_SCRIPT_NAME` | `# 定时打断连接` | 默认关闭 |
| `CRON_EXP` | `*/10 * * * *` | 5 段式 |
| `CRON_RULE` | `RULE-SET Telegram` | 空=不运行 |
| `CRON_NOTIFY` | `1` | 只在打断数 > 0 时通知 |
| `CRON_WAKE_SYSTEM` | `0` | iOS 到点唤醒 |
| `EVENT_SCRIPT_NAME` | `网络变化时打断连接` | `#` 开头禁用 |
| `EVENT_NOTIFY` | `1` | |
| `EVENT_MODE` | `change` | `change` / `leave`（仅离开 Wi-Fi） |
| `EVENT_HARD` | `0` | 1=彻底重置 |
| `REQ_SCRIPT_NAME` | `通过请求手动打断连接` | `#` 开头禁用 |
| `REQ_NOTIFY` | `1` | |
| `TOKEN` | `none` | 填了之后请求必须带 `&token=` |
| `API_KEY` | `none` | Surge 本机 HTTP API 的 key（`http-api = key@...`）；填了才能按 `ip` 精确杀、不瞬断 |
| `KEEP_RULE` | `none` | 保护名单，全局生效 |
| `HARD` | `0` | 1=彻底重置 |
| `FLUSH_DNS` | `0` | 仅 `HARD=1` 时生效 |
| `OUT_MODE` | `rule` | 当前出站模式（rule/global/direct），彻底重置时切走再切回 |
| `VERIFY` | `0` | 1=打断后复查剩余 |
| `MAX_KILL` | `0` | 单次上限，0=不限 |
| `TIMEOUT` | `10` | 秒 |
| `ENGINE` | `jsc` | `jsc` / `auto` |
| `DISMISS` | `2` | 通知自动消失秒数，0=不消失 |
| `ICON` / `ICON_COLOR` | `xmark.circle` / `#C5424A` | 面板图标 |
| `DEBUG` | `0` | 逐条打印 |

---

## 7. 开发 / 测试

```bash
node test/run.js     # 60 项（v2.2.1），模拟 Surge 运行时（$httpAPI/$network/$request/$persistentStore…）
```

`none` 表示该参数未填写（模块默认值）。

测试覆盖：面板自动刷新与点击、`?rule=` / `?id=` / `?dry=1` / `?token=`、非法正则、cron 空规则零调用、网络指纹与去抖、硬重置永不经过 `direct`、中途失败仍还原、锁互斥、API 报错。

## 8. 缓存与版本

- Surge 对远程脚本有 **24 小时**缓存（`script-update-interval` 默认 86400）。本仓库脚本文件名带版本（`kill-active-requests-v23.js`），改版时换名可以立刻生效；模块里已把间隔设为 3600。
- 面板卡片显示的是「上次运行结果」，更新模块后需要点一下卡片（或打开面板）才会刷新。

## 9. 已知限制

- Surge 的 JSC 引擎**没有 `clearTimeout`**（只有 WebView 有），脚本里必须做存在性判断，否则回调一执行就 `ReferenceError` 中止，表现为「请求卡 10 秒后落到真实 IP」或「面板一直显示旧数字」。v2.2.0 已修复（`stopTimer()`）。
- `PANEL_MODE` 默认 `reset`（不读列表，最稳）；要显示活跃请求数就设 `stats`。
- `API_KEY` 可选：填了走本机 HTTP API（127.0.0.1:6171），不填走 `$httpAPI`。
- `?rule=` 匹配的是 Surge 的 `rule` 字段原文（如 `RULE-SET Apple.lsr`、`GEOIP CN`、`FINAL`）；TCP 连接用 `ip:` 匹配 `remoteAddress`。
