# 中国移动 净化（Surge）

由中国移动 Loon 插件 [`ChinaMobile.lpx`](https://loon.103516.xyz/Plugin/ChinaMobile.lpx) 移植。原插件作者：ccyykk666、sooyaaabo、MaYIHEI。

## 安装

```
https://raw.githubusercontent.com/Yjwj205/surge-modules/main/chinamobile/ChinaMobile.sgmodule
```

Surge → 首页「模块」→ 安装新模块 → 粘贴上面的地址。

装好后在**模块参数**里调整开关：**1 = 开启，0 = 关闭**（默认值见下表）。

## 参数（0/1）

| 分类 | 参数 | 默认 | 说明 |
|---|---|---|---|
| 底栏 | `BottomClean` | 1 | 隐藏底栏 AI 灵犀入口 |
| 底栏 | `HideBottomShop` | 0 | 软隐藏底栏「爱购」 |
| 底栏 | `HideBottomVideo` | 0 | 软隐藏底栏「娱乐 / 视频 / 探索」 |
| 底栏 | `HideBottomComm` | 0 | 软隐藏底栏「通信」（通话/短信入口，默认关） |
| 底栏 | `BottomBadgeClean` | 0 | 清除底栏红点与「领话费」角标 |
| 搜索 | `SearchPageClean` | 1 | 搜索页广告净化 |
| 消息 | `MessageAdClean` | 1 | 消息页广告净化 |
| 首页 | `HomeBasicClean` | 1 | 首页基础净化 |
| 首页 | `HideTopFamily` | 0 | 隐藏顶部 Tab「爱家」 |
| 首页 | `HideTopAge` | 0 | 隐藏顶部 Tab「网龄」 |
| 首页 | `HideTopPhone` | 0 | 隐藏顶部 Tab「手机」 |
| 首页 | `HideTopNearby` | 0 | 隐藏顶部 Tab「附近厅」 |
| 首页 | `HideTopAI` | 0 | 隐藏顶部 Tab「AI 尝鲜」 |
| 首页 | `HideTopEnterprise` | 0 | 隐藏顶部 Tab「政企」 |
| 通信 | `CommunicationAdClean` | 1 | 通讯录内广告 |
| 我的 | `MineClean` | 1 | 「我的」基础净化 |
| 我的 | `ServicePageClean` | 1 | 「我的服务」子模块广告 |
| 我的 | `HideMyCheckIn` | 0 | 隐藏「签到浮窗」 |
| 我的 | `HideMyMarketing` | 0 | 隐藏「营销区域」 |
| 我的 | `HideMyServices` | 0 | 隐藏「我的服务」 |
| 我的 | `HideMyFamilyCube` | 0 | 隐藏「我的家庭」 |
| 我的 | `HideMyDevicesCube` | 0 | 隐藏「我的设备」 |
| 我的 | `HideMyMiniProgram` | 0 | 隐藏「我的账户」 |
| 我的 | `HideMyDigitalHuman` | 0 | 隐藏「AI 智能助理」 |
| 我的 | `HideMySelections` | 0 | 隐藏「我的优选」 |
| 我的 | `HideMyGroup` | 0 | 隐藏「我的集团」 |
| 我的 | `HideMyRingtone` | 0 | 隐藏「我的彩铃」 |
| 我的 | `HideMyCloudDrive` | 0 | 隐藏「我的云盘」 |
| 我的 | `HideMyToolbox` | 0 | 隐藏「百宝箱」 |
| 我的 | `HideMyLifeServices` | 0 | 隐藏「生活服务」 |
| 小组件 | `CMCC_Cookie` | 0 | 抓取登录 Cookie（Scripting 中国移动小组件用） |

## 底栏精简（软隐藏）

底栏由 `bottomNavigationService/getNavigationInfo`（`configProvinceList[].navigationList`）
和 `init/getNavigation`（`bnavigationService.navigationList`）下发。

- **不能删除 tab 对象**：2026-12-06 在贵州 851 实测，删掉「通信/爱购/探索」后 App 启动直接闪退，
  客户端按 `iconType` 槽位取对象，中间槽位缺失就越界。
- 现在的做法是**软隐藏**：保留对象和 `iconType`，标题用零宽字符、URL 指向
  `https://127.0.0.1/`、`navigationType=1`，图标换成 180×180 的**全透明 PNG**。
  这样客户端认为它是一个正常的 H5 tab，不会补内置页。
- **图标/标题/URL 都不能留空**：实测留空会被客户端当成“缺失槽位”，自动补内置探索/爱购页，
  底栏出现双爱购。零宽标题 + 无效 URL + 透明图可以保住槽位、又不显示内容。
- **首页 / 我的 恒定保留**；原生 tab（`nativeFunc` 非空 / `navigationType=3`）自动跳过。
- 「通信」的「领话费」不是气泡字段，而是画在 180×180 图标 GIF 里；`BottomBadgeClean`
  会把通信的 `imgSelected`/`imgUnSelected` 换成仓库 `icons/comm-selected.png`、
  `icons/comm-unselected.png`（去角标版）。
- 已知限制：软隐藏后空白槽位仍可点击，会打开一个空白页；这是客户端槽位逻辑决定的，
  目前没有既能彻底移除、又不会闪退的方案。

## 与 Loon 版的对应

> 已用 Surge 官方校验服务（`services.nssurge.com/v1/config/validate`）核对：Surge 的 URL Rewrite 只认 `header / 302 / 307 / reject`，策略里也没有 `REJECT-200` / `REJECT-DICT`，因此两条拒绝规则改用 `[Map Local]`。

| Loon | Surge |
|---|---|
| `[Argument] xxx = switch, true/false` | `#!arguments` 参数表，取值 `1/0` |
| `request ... then reject(200)` | `[Map Local] ... data-type=text data="" status-code=200`（Surge 没有 `reject-200`） |
| `request ... then reject_dict(200)` | `[Map Local] ... data-type=text data="{}" status-code=200`（Surge 没有 `reject-dict`） |
| `response.json.replace("data", null)` | 并入 `ChinaMobile.js` 的首页脚本 |
| `response.json.jq(".body=[]")` | 并入 `ChinaMobile.js` 的首页脚本 |
| `script(..., {A, B, C})` 位置参数 | `argument="A={{{A}}}&B={{{B}}}..."`，脚本内解析 |
| 6 条 `response` 脚本 | 合并为 1 条 `ChinaMobile-Ads`（脚本按 URL 自行分发） |
| `[MitM] hostname` | `[MITM] hostname = %APPEND%` |

脚本改动只有三处（算法、加密、过滤逻辑原样未动）：

1. `$argument` 同时兼容 Loon 的对象和 Surge 的 `K=V&K=V` 字符串；
2. 开关识别 `1/0`（也兼容 `true/false`），未填或占位符未替换时回落到默认值；
3. `content-length` 截断失败时回退整段 body（Surge 解压后长度常大于头部声明）。

## 文件

| 文件 | 说明 |
|---|---|
| `ChinaMobile.sgmodule` | 模块本体 |
| `ChinaMobile.js` | 去广告主脚本（原 `ChinaMobile.ads.js`） |
| `ChinaMobile.cookie.js` | Cookie 抓取脚本（上游 MaYIHEI/paperclip `cmcc.js` v2026-11-19.r13 快照 + `CMCC_Cookie=0` 时直接放行） |
| `test-ads.js` / `test-cookie.js` / `test-bottom.js` / `test-nonce.js` | Node 行为测试 |
| `icons/comm-selected.png`、`icons/comm-unselected.png` | 去掉「领话费」的通信图标 |

## 注意

- 需要先在 Surge 里装好并信任 MITM 证书，否则 HTTPS 改写不生效。
- `CMCC_Cookie` 默认关闭；要抓 Cookie 时设为 1，打开中国移动 App 触发一次登录，抓完改回 0 即可。
- 本模块只 MITM 了 `client.app.coc.10086.cn`、`h.app.coc.10086.cn`、`app.10086.cn`、`touch.10086.cn`、`ad.mcloud.139.com`（与原 Loon 插件一致）。原插件里另外两条 Cookie 触发点（`clientaccess.10086.cn`、`h5.bj.10086.cn`）不在 MITM 列表内，和 Loon 版一样不会生效；如需启用，自行把这两个域名加到模块的 MITM 行。
- 上游脚本更新后本仓库不会自动跟进。
