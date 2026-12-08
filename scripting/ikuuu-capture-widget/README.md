# 签到抓 CK 开关（Scripting 小组件）

配合 **iKuuu 每日签到** 与 **NodeSeek 签到增强版** 使用：在主屏小组件上一键开启 / 关闭两个模块的 Cookie 抓取，并查看已存 CK 的剩余天数。

## 原理

Surge 的 HTTP API 只能启用 / 停用整个模块，不能修改模块参数。

所以两个抓取脚本都额外支持一个**运行时开关**（存在 Surge `$persistentStore`）：

| 模块 | 运行时键 | 覆盖的模块参数 |
|---|---|---|
| iKuuu | `ikuuu_capture_switch` | `capture` |
| NodeSeek | `ns_capture_switch` | `ENABLE_CAPTURE` |

每个键的取值：

| 值 | 行为 |
|---|---|
| `on` | 强制开启抓取（覆盖模块参数 `false`） |
| `off` | 强制关闭抓取 |
| 未设置 | 跟随模块参数 |

小组件通过 Surge HTTP API `POST /v1/scripting/evaluate` 读写这些键，并读取已存 CK（iKuuu 的 `expire_in`、NodeSeek 的 `NS_LOON_COOKIE_EXPIRY`）计算剩余天数。

## 安装

1. **先更新两个签到模块**到 2026-12-09 版（抓取脚本地址已带 `?v=20261209`，模块更新后才会拉到支持运行时开关的新脚本）：
   - iKuuu 每日签到
   - NodeSeek 签到增强版
2. 安装本脚本（二选一）：
   - 用 Safari 打开一键导入链接：
     `https://www.scripting.fun/import_scripts/?urls=%5B%22https%3A%2F%2Fraw.githubusercontent.com%2FYjwj205%2Fsurge-modules%2Fmain%2Fscripting%2FiKuuu-Capture-1.1.1.scripting%22%5D`
   - 或打开 raw 地址：`https://raw.githubusercontent.com/Yjwj205/surge-modules/main/scripting/iKuuu-Capture-1.1.1.scripting`
3. 打开脚本，填写 Surge HTTP API：
   - 主机：默认 `127.0.0.1`
   - 端口：默认 `6171`
   - Key：**必填**，在 Surge → 设置 → HTTP API 里查看
4. 回到主屏，添加 **Scripting** 小组件并选择本脚本。

## 使用

- 小组件上每个模块一个开关：点击立即开启 / 关闭抓取
- 下方小字显示：开/关 · 来源（运行时 / 跟随模块）· CK 剩余天数
- App 内页面：每个模块都有「开启 / 关闭 / 跟随模块」三个按钮
- 关闭抓取不会影响签到：签到脚本仍然使用已保存的 CK
- CK 快过期时，各签到模块本身仍会提醒

## 说明

- 运行时开关存在 Surge 的 persistent store 里，和模块脚本共用
- 如果抓取脚本没有更新，切换开关不会生效；请先在 Surge 里更新对应模块
- 本项目不内置 API Key，安装后需自己填一次
- 小组件如果读不到 `127.0.0.1`，把主机改成局域网 IP（Surge 需监听 `0.0.0.0`）
