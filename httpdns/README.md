# HTTPDNS 拦截器 · 放行美团自用副本

原版：[QingRex/LoonKissSurge](https://github.com/QingRex/LoonKissSurge) / hub.kelee.one 的 `HTTPDNS拦截器`（作者 可莉🅥、VirgilClyne）

安装：`https://raw.githubusercontent.com/Yjwj205/surge-modules/main/httpdns/httpdns-blocker-lite.sgmodule`

## 基线

不是直接抄上游，而是**照抄本机 2026-12-11 实际生效的那 157 条规则 + 6 条 Map Local**（从 Surge `GET /v1/profiles/current` 合并结果里逐条提取、顺序未改），所以和你现在跑的版本行为一致——上游公开仓库那份已经落后 23 条（缺 `hdns.k-dyn.com`、优酷 `xpis-*-xcdn` 等）。

## 只改了三处

1. 删掉 3 条 `DOMAIN,httpdns*.meituan.com,REJECT`
2. 在规则最前面插入 6 条美团 HTTPDNS 的 `DIRECT` 例外，抢在 `DOMAIN-KEYWORD,httpdns,REJECT` 之前命中：
   - `httpdns.meituan.com` / `httpdnsvip` / `httpdnsmultiapi` / `httpdnsmultiapivip`
   - `dnspod.meituan.httpdns.qcloud.com` / `dnspod.meituan.httpdns.start.qcloud.com`
3. `[MITM]` 只保留 6 条 Map Local 用到的 6 个域（原模块 MITM 列表无法从 Surge 合并结果里拆出来，按 Map Local 反推即可）

其他 App 的 httpdns 依旧照旧拦截，只是美团这一家放行。

## 使用

1. 安装本模块
2. **停用（或删除）原来的 `HTTPDNS拦截器`**，否则旧的规则仍然生效
3. 配套安装 [`../meituan/meituan-lite.sgmodule`](../meituan/meituan-lite.sgmodule)，并停用原版 `美团App 12.67.403`

## 代价

- 上游更新不会自动跟进（这份是快照）。上游改规则时，需要重新提一遍
- 美团 HTTPDNS 放行后，理论上它可以用"IP 直连"绕过域名规则，但 shark 域名 + 46 条广告 IP 段拦截仍在，广告侧没有观察到回潮
