import { Widget } from "scripting"
import { LargeWidgetView } from "./components/LargeWidgetView"
import { MediumWidgetView } from "./components/MediumWidgetView"
import { fetchMetrics, getCachedMetrics } from "./services/metrics"
import { getControlSettings, getSettings } from "./services/settings"
import { fetchControl } from "./services/surge-api"
import { refreshSubscriptionsIfStale } from "./services/subscription"
import type { MetricsResult } from "./services/types"

async function loadResult(): Promise<MetricsResult> {
  try {
    const result = await fetchMetrics()
    if (result.ok || result.cache) return result
    const cache = getCachedMetrics()
    return cache ? { ok: false, error: result.error, cache } : result
  } catch (error) {
    const cache = getCachedMetrics()
    return {
      ok: false,
      error: {
        code: "unknown",
        message: "小组件加载失败",
        detail: error instanceof Error ? error.message : String(error),
      },
      cache: cache || undefined,
    }
  }
}

async function run() {
  const settings = getSettings()

  // Pull metrics and the outbound state together; a control failure must never
  // block the metrics view (the cached mode chip simply stays as-is).
  const controlTask = getControlSettings().showControls
    ? fetchControl().catch(() => null)
    : Promise.resolve(null)

  const subscriptionTask = getSettings().subscriptionUrls.length
    ? refreshSubscriptionsIfStale().catch(() => null)
    : Promise.resolve(null)

  const [result] = await Promise.all([loadResult(), controlTask, subscriptionTask])

  const family = String(Widget.family || "systemMedium")
  const minutes = Math.max(5, settings.reloadMinutes || 5)
  const nextRequestedAt = new Date(Date.now() + minutes * 60 * 1000)
  const view = family.toLowerCase().includes("large")
    ? <LargeWidgetView result={result}/>
    : <MediumWidgetView result={result}/>

  Widget.present(view, {
    reloadPolicy: {
      policy: "after",
      date: nextRequestedAt,
    },
  })
}

run()
