import { HStack, Spacer, Text, VStack, ZStack } from "scripting"
import { formatBytes, formatCount, formatCountFloor, formatMemory, formatUptime } from "../services/format"
import { getCachedControl, getControlSettings, getSettings, getSubscriptionAttempt } from "../services/settings"
import { getCachedSubscriptionInfos } from "../services/subscription"
import type { MetricsResult, MetricsSnapshot } from "../services/types"
import { C, EmptyState, Header, RateCard, StatusBlock, SubscriptionBlock, SubscriptionRefresh, VersionLabel } from "./WidgetPrimitives"

type Props = { result: MetricsResult }

function snapshotOf(result: MetricsResult): MetricsSnapshot | null {
  return result.ok ? result.snapshot : result.cache || null
}

export function MediumWidgetView({ result }: Props) {
  const snapshot = snapshotOf(result)
  const live = result.ok
  const errorText = result.ok ? "" : result.error.message
  const settings = getSettings()

  if (!snapshot) {
    return <ZStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }} widgetBackground={settings.backgroundStyle === "clear" ? "clear" : C.bg}>
      <EmptyState title={result.ok ? "暂无数据" : "尚未配置"} detail={result.ok ? "等待下一次刷新" : errorText || "打开脚本填写 Surge HTTP API"}/>
    </ZStack>
  }

  const down = formatBytes(snapshot.totalInBytes)
  const up = formatBytes(snapshot.totalOutBytes)
  const mem = formatMemory(snapshot.memoryBytes)
  const wantsId = settings.requestStat !== "active"
  const requestId = wantsId && snapshot.requestTotalRaw != null ? snapshot.requestTotalRaw : null
  const requestValue = wantsId
    ? (requestId != null ? formatCountFloor(requestId) : "—")
    : snapshot.activeRequests == null ? "—" : formatCount(snapshot.activeRequests)
  const requestLabel = wantsId ? "请求数量" : "活跃请求"
  const requestIcon = "list.number"
  const dns = snapshot.dnsCacheEntries == null ? "—" : String(Math.round(snapshot.dnsCacheEntries))
  const uptime = formatUptime(snapshot.uptimeSeconds)
  const bans = snapshot.activeBans == null ? 0 : Math.max(0, Math.round(snapshot.activeBans))
  const control = getCachedControl()
  const controlSettings = getControlSettings()
  const showControls = controlSettings.showControls
  const subscriptionInfos = getCachedSubscriptionInfos()
  const subscriptionNames = settings.subscriptionNames
  const subscriptionBlocks = subscriptionInfos.slice(0, 2)
  const extraSubscriptions = Math.max(0, subscriptionInfos.length - subscriptionBlocks.length)
  const subscriptionUpdated = subscriptionInfos.reduce((latest, info) => (info.fetchedAt > latest ? info.fetchedAt : latest), "")
  const subscriptionAttempt = getSubscriptionAttempt()
  const subscriptionWarn = Boolean(subscriptionAttempt && !subscriptionAttempt.ok && subscriptionAttempt.at > subscriptionUpdated)
  const globalPolicy = showControls && control?.mode === "proxy" ? control.globalPolicy : null

  return <VStack spacing={0} alignment="leading" frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }} padding={{ horizontal: 14, top: 9, bottom: 8 }} widgetBackground={settings.backgroundStyle === "clear" ? "clear" : C.bg}>
    <Header fetchedAt={snapshot.fetchedAt} cached={!live} inset={8} titleFont={14} mode={showControls ? control?.mode ?? null : null} policy={globalPolicy}/>

    <HStack spacing={8} alignment="center" frame={{ maxWidth: "infinity" }} padding={{ top: 4 }}>
      <RateCard icon="arrow.down.circle.fill" label="累计下行" value={down} color={C.down}/>
      <HStack frame={{ width: 1, height: 43 }} background={C.track}/>
      <RateCard icon="arrow.up.circle.fill" label="累计上行" value={up} color={C.up}/>
    </HStack>

    <HStack frame={{ maxWidth: "infinity", height: 1 }} background={C.track}/>

    <HStack alignment="center" frame={{ maxWidth: "infinity" }} padding={{ top: 3, bottom: 3 }}>
      <StatusBlock icon="cpu" label="内存占用" value={mem} color={C.accent}/>
      <Spacer/>
      <StatusBlock icon={requestIcon} label={requestLabel} value={requestValue} color={C.accent}/>
      <Spacer/>
      <StatusBlock icon="globe" label="DNS 缓存" value={dns} color={C.accent}/>
      <Spacer/>
      <StatusBlock icon="clock" label="运行时长" value={uptime} color={C.accent}/>
    </HStack>

    <HStack frame={{ maxWidth: "infinity", height: 1 }} background={C.track}/>

    {subscriptionBlocks.length ? (
      <HStack spacing={6} alignment="center" frame={{ maxWidth: "infinity" }} padding={{ horizontal: 8, top: 5 }}>
        {subscriptionBlocks.map((info, index) => (
          <SubscriptionBlock
            key={info.url}
            name={subscriptionNames[info.url] || `机场 ${index + 1}`}
            info={info}
            font={9}
          />
        ))}
        <SubscriptionRefresh fetchedAt={subscriptionUpdated} extra={extraSubscriptions} warn={subscriptionWarn}/>
      </HStack>
    ) : (
      <HStack alignment="center" frame={{ maxWidth: "infinity" }} padding={{ horizontal: 8, top: 3 }}>
        {bans > 0
          ? <Text font={10} fontWeight="medium" foregroundStyle={C.warn}>未授权封禁 {bans}</Text>
          : <Text font={10} fontWeight="medium" foregroundStyle={C.tertiary}>引擎累计 · 重启归零</Text>}
        <Spacer/>
        <VersionLabel value={snapshot.buildLabel} font={10}/>
      </HStack>
    )}

    {!live && errorText ? <Text font={8} foregroundStyle={C.warn} lineLimit={1} padding={{ top: 2 }}>{errorText}</Text> : null}
  </VStack>
}
