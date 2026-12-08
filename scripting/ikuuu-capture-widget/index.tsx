import {
  Button,
  Divider,
  Group,
  HStack,
  Navigation,
  NavigationStack,
  ScrollView,
  Script,
  Spacer,
  Text,
  TextField,
  VStack,
  Widget,
  useEffect,
  useState,
} from "scripting"
import type { CaptureItem, CaptureKind, CaptureState } from "./surge"
import {
  clearOverride,
  getConfig,
  loadState,
  saveConfig,
  setCapture,
} from "./surge"

function fmtExpire(ts: number | null): string {
  if (!ts) return "—"
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, "0")
  const mm = String(d.getMinutes()).padStart(2, "0")
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`
}

function sourceText(item: CaptureItem): string {
  if (!item.ok) return item.error || "读取失败"
  if (item.source === "runtime") return "来源：运行时开关（优先于模块参数）"
  if (item.source === "module") return "来源：模块参数（无运行时覆盖）"
  return "来源：未知（模块可能未启用）"
}

function CaptureCard({
  item,
  busy,
  onApply,
}: {
  item: CaptureItem
  busy: boolean
  onApply: (kind: CaptureKind, action: "on" | "off" | "auto") => void
}) {
  const color = !item.ok ? "systemGray" : item.enabled ? "systemGreen" : "systemOrange"

  return (
    <VStack alignment={"leading"} spacing={7}>
      <HStack>
        <Text font={16} fontWeight={"bold"}>{item.name}</Text>
        <Spacer />
        <Text font={13} fontWeight={"semibold"} foregroundStyle={color}>
          {!item.ok ? "不可用" : item.enabled ? "开启" : "关闭"}
        </Text>
      </HStack>

      <Text font={11} foregroundStyle={"secondaryLabel"}>{sourceText(item)}</Text>

      <HStack>
        <Text font={12} foregroundStyle={"secondaryLabel"}>已存 CK</Text>
        <Spacer />
        <Text font={12}>{item.hasCookie ? "有" : "没有"}</Text>
      </HStack>
      <HStack>
        <Text font={12} foregroundStyle={"secondaryLabel"}>剩余</Text>
        <Spacer />
        <Text font={12}>
          {item.hasCookie
            ? item.ckDays == null
              ? "未知"
              : item.ckDays <= 0
                ? "已过期"
                : `${item.ckDays} 天`
            : "—"}
        </Text>
      </HStack>
      <HStack>
        <Text font={12} foregroundStyle={"secondaryLabel"}>到期</Text>
        <Spacer />
        <Text font={12}>{fmtExpire(item.ckExpireAt)}</Text>
      </HStack>

      <HStack spacing={8}>
        <Button title="开启" action={() => onApply(item.kind, "on")} disabled={busy} />
        <Button title="关闭" action={() => onApply(item.kind, "off")} disabled={busy} />
        <Button title="跟随模块" action={() => onApply(item.kind, "auto")} disabled={busy} />
      </HStack>
    </VStack>
  )
}

function MainView() {
  const dismiss = Navigation.useDismiss()
  const [state, setState] = useState<CaptureState | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [host, setHost] = useState(getConfig().host)
  const [port, setPort] = useState(getConfig().port)
  const [apiKey, setApiKey] = useState(getConfig().apiKey)

  async function reload() {
    setBusy(true)
    const s = await loadState()
    setState(s)
    setBusy(false)
  }

  useEffect(() => {
    reload()
  }, [])

  async function apply(kind: CaptureKind, action: "on" | "off" | "auto") {
    setBusy(true)
    setMessage("")
    try {
      if (action === "auto") {
        await clearOverride(kind)
        setMessage(`${kind === "ikuuu" ? "iKuuu" : "NodeSeek"}：已清除运行时开关，恢复跟随模块参数`)
      } else {
        await setCapture(kind, action === "on")
        setMessage(`${kind === "ikuuu" ? "iKuuu" : "NodeSeek"}：已${action === "on" ? "开启" : "关闭"}抓取`)
      }
      Widget.reloadAll()
      await reload()
    } catch (e) {
      setMessage("操作失败：" + e)
      setBusy(false)
    }
  }

  function applyConfig() {
    saveConfig(host, port, apiKey)
    setMessage("已保存连接设置")
    Widget.reloadAll()
    reload()
  }

  const s = state
  const online = !!s && s.ok

  return (
    <NavigationStack>
      <Group
        navigationTitle={"抓 CK 开关"}
        navigationBarTitleDisplayMode={"inline"}
        toolbar={{
          cancellationAction: <Button title="完成" action={dismiss} />,
        }}
      >
        <ScrollView>
          <VStack alignment={"leading"} spacing={14} padding={16}>

            <HStack>
              <Text font={13} foregroundStyle={"secondaryLabel"}>Surge</Text>
              <Spacer />
              <Text font={13} foregroundStyle={online ? "systemGreen" : "systemRed"}>
                {busy && !s ? "读取中…" : online ? "在线" : "未连接"}
              </Text>
            </HStack>

            {s && s.error && !online ? (
              <Text font={11} foregroundStyle={"systemRed"}>{s.error}</Text>
            ) : null}

            <Divider />

            {s ? (
              <CaptureCard item={s.ikuuu} busy={busy} onApply={apply} />
            ) : (
              <Text font={12} foregroundStyle={"secondaryLabel"}>读取中…</Text>
            )}

            <Divider />

            {s ? (
              <CaptureCard item={s.nodeseek} busy={busy} onApply={apply} />
            ) : (
              <Text font={12} foregroundStyle={"secondaryLabel"}>读取中…</Text>
            )}

            {message ? (
              <Text font={12} foregroundStyle={"secondaryLabel"}>{message}</Text>
            ) : null}

            <Divider />

            <VStack alignment={"leading"} spacing={8}>
              <Text font={13} fontWeight={"semibold"}>Surge HTTP API</Text>
              <Text font={11} foregroundStyle={"secondaryLabel"}>
                在 Surge → 设置 → HTTP API 中查看主机、端口和密钥。默认 127.0.0.1:6171，密钥必填。
                小组件如果读不到本机回环地址，可把主机改成局域网 IP（需 http-api 监听 0.0.0.0）。
              </Text>
              <TextField
                title="主机"
                value={host}
                onChanged={setHost}
                prompt="127.0.0.1"
              />
              <TextField
                title="端口"
                value={port}
                onChanged={setPort}
                prompt="6171"
              />
              <TextField
                title="API Key"
                value={apiKey}
                onChanged={setApiKey}
                prompt="在 Surge 设置里查看"
              />
              <Button title="保存连接设置" action={applyConfig} disabled={busy} />
            </VStack>

            <Text font={11} foregroundStyle={"secondaryLabel"}>
              说明：开启/关闭写的是运行时开关（iKuuu 用 ikuuu_capture_switch，NodeSeek 用 ns_capture_switch），
              抓取脚本会优先读它；点「跟随模块」清掉运行时覆盖，回到模块参数的值。
              切换后如果脚本仍是旧版，请更新一次对应的签到模块（脚本地址已带版本号）。
            </Text>

          </VStack>
        </ScrollView>
      </Group>
    </NavigationStack>
  )
}

Navigation.present({ element: <MainView /> }).then(() => {
  Script.exit()
})
