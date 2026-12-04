# PCDN 拦截 · Surge

把 Loon 的 [PCDN-Block 规则集](https://raw.githubusercontent.com/DuoJLa/Loon/main/pcdn-block/PCDN-Block.list)（来源 [DuoJLa/Loon](https://github.com/DuoJLa/Loon)，原始出处 pastebin `cyKBv0qK`）转成 Surge 可用的形式，用来阻断 PCDN 节点偷偷上传、占用家宽上传带宽。

- 规则数：**78 条**（72 `DOMAIN-SUFFIX` / 3 `DOMAIN` / 3 `DOMAIN-KEYWORD`）
- 策略：`REJECT`
- 转换日期：2026-12-03

## 语法差异

Loon 和 Surge 的 `DOMAIN` / `DOMAIN-SUFFIX` / `DOMAIN-KEYWORD` 写法完全一致，所以规则本身不需要改写。唯一的区别在**外部规则集文件**：

| | 写法 |
| --- | --- |
| Loon 列表 | `DOMAIN-SUFFIX,example.com,REJECT` |
| Surge 规则集 | `DOMAIN-SUFFIX,example.com`（策略写在引用它的那一行） |

因此 `PCDN-Block.list` 去掉了每行末尾的策略列，策略改由 `RULE-SET` 指定。

## 用法一：装模块（推荐，一键开关）

在 Surge 里打开这个链接即可安装：

```
https://raw.githubusercontent.com/Yjwj205/surge-modules/main/pcdn-block/PCDN-Block.sgmodule
```

模块版把 78 条规则**插入到规则列表顶部**（Surge 模块的规则只能插在最前），策略固定 `REJECT`。装好后可在「模块」里随时开关。

## 用法二：作为规则集引用

在 Surge 配置的 `[Rule]` 段里加一行（位置按需要放，一般放在靠前即可）：

```
RULE-SET,https://raw.githubusercontent.com/Yjwj205/surge-modules/main/pcdn-block/PCDN-Block.list,REJECT
```

规则集方式的好处是策略可以换：`REJECT`（返回伪造响应，最快）/ `REJECT-DROP`（直接丢包，更彻底但对某些 App 会表现为超时）/ 或你自己的策略组。

也可以配合 `[Ruleset]` 段给规则集起个名字：

```
[Ruleset]
PCDN = ruleset,https://raw.githubusercontent.com/Yjwj205/surge-modules/main/pcdn-block/PCDN-Block.list,policy=REJECT

[Rule]
RULE-SET,PCDN,REJECT
```

## 注意事项

- `DOMAIN-KEYWORD`（`smogfly` / `wuchuyun` / `wuchucloud`）是子串匹配，范围比域名规则宽，如果发现误杀可以删掉这三行。
- 列表里包含 `data.bilibili.com`、`dataflow.biliapi.com`、`cm.bilibili.com` 与 `mcdn.bilivideo.*`、`ppio.bilivideo.com`、`kodo.bilivideo.com` 等 B 站相关域名，属于 PCDN 上传上报/调度域名，拦截后不影响正常看视频。
- 上游列表更新后需要重新生成（见下）。

## 重新生成

```bash
curl -sL https://raw.githubusercontent.com/DuoJLa/Loon/main/pcdn-block/PCDN-Block.list -o pcdn.list
python3 gen.py   # 生成 out/PCDN-Block.list 与 out/PCDN-Block.sgmodule
```

`gen.py` 会做去重、去掉多余空白、校验域名格式，并同时输出两种格式。
