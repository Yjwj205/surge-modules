import { Button, HStack, Image, Spacer, Text, VStack, Widget } from "scripting"
import type { CaptureItem, CaptureState } from "./surge"
import { loadState } from "./surge"
import { RefreshCaptureIntent, SetCaptureIntent } from "./app_intents"

function ckText(item: CaptureItem): string {
  if (!item.hasCookie) return "未保存"
  if (item.ckDays == null) return "未知"
  if (item.ckDays <= 0) return "已过期"
  return `${item.ckDays} 天`
}

function sourceText(item: CaptureItem): string {
  if (!item.ok) return item.error || "未连接"
  if (item.source === "runtime") return "运行时"
  if (item.source === "module") return "跟随模块"
  return "未知"
}

function ItemRow({ item, compact }: { item: CaptureItem; compact: boolean }) {
  const on = item.enabled
  const color = !item.ok ? "systemGray" : on ? "systemGreen" : "systemOrange"

  return (
    <VStack alignment={"leading"} spacing={1}>
      <HStack spacing={5}>
        <Image
          systemName={item.kind === "ikuuu" ? "key.fill" : "checkmark.seal.fill"}
          imageScale={"small"}
          foregroundStyle={color}
        />
        <Text font={compact ? 11 : 13} fontWeight={"semibold"}>{item.name}</Text>
        <Spacer />
        <Button
          title={on ? "关闭" : "开启"}
          intent={SetCaptureIntent(`${item.kind}:${on ? "off" : "on"}`)}
          buttonStyle={"bordered"}
          tint={color}
        />
      </HStack>
      <Text font={compact ? 9 : 10} foregroundStyle={"secondaryLabel"} lineLimit={1}>
        {item.ok
          ? `${on ? "开" : "关"} · ${sourceText(item)} · CK ${ckText(item)}`
          : sourceText(item)}
      </Text>
    </VStack>
  )
}

function CaptureView({ state }: { state: CaptureState }) {
  const family = String(Widget.family || "systemMedium")
  const compact = family === "systemSmall" || family.indexOf("accessory") === 0

  // 锁屏配件：只显示两项开关状态
  if (family === "accessoryRectangular") {
    return (
      <HStack spacing={6}>
        <Image systemName={"key.fill"} />
        <Text font={11}>iKuuu {state.ikuuu.enabled ? "开" : "关"}</Text>
        <Text font={11}>NS {state.nodeseek.enabled ? "开" : "关"}</Text>
      </HStack>
    )
  }

  return (
    <VStack
      alignment={"leading"}
      spacing={compact ? 4 : 7}
      padding={compact ? 10 : 12}
      frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
    >
      <HStack spacing={5}>
        <Image systemName={"key.fill"} foregroundStyle={"systemPink"} imageScale={"small"} />
        <Text font={compact ? 12 : 14} fontWeight={"bold"}>抓 CK 开关</Text>
        <Spacer />
        <Button
          intent={RefreshCaptureIntent(undefined)}
          buttonStyle={"plain"}
          tint={"secondaryLabel"}
        >
          <Image systemName={"arrow.clockwise"} imageScale={"small"} />
        </Button>
      </HStack>

      <ItemRow item={state.ikuuu} compact={compact} />
      <ItemRow item={state.nodeseek} compact={compact} />

      <Spacer />

      {compact ? null : (
        !state.ok
          ? <Text font={9} foregroundStyle={"systemRed"} lineLimit={1}>{state.error || "Surge 未连接"}</Text>
          : <Text font={9} foregroundStyle={"secondaryLabel"} lineLimit={1}>
              更新 {new Date(state.fetchedAt).toLocaleTimeString()}
            </Text>
      )}
    </VStack>
  )
}

async function main() {
  const state = await loadState()
  Widget.present(<CaptureView state={state} />, {
    reloadPolicy: {
      policy: "after",
      date: new Date(Date.now() + 15 * 60 * 1000),
    },
  })
}

main()
